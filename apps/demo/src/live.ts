import {
  TESTNET,
  assessDependencyRule,
  createServer,
  fromHex,
  getNpmKeys,
  getPackage,
  isSignedByNpm,
  measureCoverage,
  parseSpec,
  readBuilder,
  readHeartbeat,
  readRecord,
  registry as registryContract,
  utf8,
  type Heartbeat,
  type PackageRef,
  type RecordState,
} from "@fusebell/core";
import axios from "../data/axios-1.14.1.json";
import nx from "../data/nx-devkit-21.5.0.json";
import npmKeys from "../data/npm-keys.json";
import { Problem } from "./language.js";
import deployment from "../../../deployment.json";
import { runAttack, type AttackEvent } from "./attack.js";

/** Everything that needs the network. It brings Stellar's SDK along, so it is loaded on demand. */

/** Seconds a claim stays open on the registry made for this page. */
const REPLAY_WINDOW = 20;
const NPM_TIMEOUT_MS = 30_000;

export const server = createServer(TESTNET);

export const runLiveAttack = (onEvent: (event: AttackEvent) => void) =>
  runAttack({
    network: TESTNET,
    deployment,
    registry: deployment.replayRegistry,
    release: { ...nx, signature: fromHex(nx.signature) },
    before: nx.before,
    repository: nx.repository,
    window: REPLAY_WINDOW,
    onEvent,
  });

/** The network's error for a signature that does not fit. Any other error says nothing about it. */
const WRONG_SIGNATURE = /Error\(Crypto/;

/** Asks the registry contract. Returns null if it accepts the signature, else its refusal. */
export async function askContract(signature: string): Promise<string | null> {
  const client = new registryContract.Client({ contractId: deployment.registry, ...TESTNET, server });
  const { simulation } = await client.verify({
    name: utf8(axios.name),
    version: utf8(axios.version),
    integrity: utf8(axios.integrity),
    signature: fromHex(signature),
  });
  if (!simulation) throw new Problem("The contract gave no answer.");
  if (!("error" in simulation)) return null;
  const reason = simulation.error.split("\n", 1)[0]!;
  if (!WRONG_SIGNATURE.test(reason)) throw new Problem("The contract could not check it: {reason}", { reason });
  return reason;
}

export interface PackageReport {
  name: string;
  version: string;
  signed: boolean;
  maintainers: string[];
  stable: number;
  recorded: number;
  builtBy: Awaited<ReturnType<typeof readBuilder>>;
  rule: ReturnType<typeof assessDependencyRule>;
}

/** npm does not let browsers read its key list, so the page carries a copy. */
const savedKeys = () => getNpmKeys({ fetch: async () => Response.json(npmKeys) });

export async function inspectPackage(text: string): Promise<PackageReport> {
  const { name, wanted } = parseSpec(text.trim());
  const request = { signal: AbortSignal.timeout(NPM_TIMEOUT_MS) };
  const [pkg, keys] = await Promise.all([getPackage(name, request), savedKeys()]);
  const version = pkg!.tags[wanted] ?? wanted;
  const release = pkg!.releases.find((candidate) => candidate.version === version);
  if (!release) throw new Problem("npm does not list {release}.", { release: `${name}@${version}` });
  const { stable, recorded } = measureCoverage(pkg!);
  return {
    name,
    version,
    signed: await isSignedByNpm(release, keys),
    maintainers: pkg!.maintainers,
    stable,
    recorded,
    builtBy: await readBuilder(release, request),
    rule: assessDependencyRule(pkg!),
  };
}

/** What the registry says about a package at this moment. */
export const recordState = (ref: PackageRef): Promise<RecordState | null> =>
  readRecord(server, deployment.registry, ref);

export const heartbeat = (watcher: string): Promise<Heartbeat | null> =>
  readHeartbeat(server, watcher);
