import {
  CallRefused,
  TESTNET,
  assessDependencyRule,
  createServer,
  fromHex,
  getNpmKeys,
  getPackage,
  isSignedByNpm,
  measureCoverage,
  parseSpec,
  policy as policyContract,
  readBuilder,
  readHeartbeat,
  readRecord,
  registry as registryContract,
  utf8,
  type Heartbeat,
  type PackageRef,
  type RecordState,
} from "@fusebell/core";
import { Asset, StrKey } from "@stellar/stellar-sdk/base";
import axios from "../data/axios-1.14.1.json";
import nx from "../data/nx-devkit-21.5.0.json";
import npmKeys from "../data/npm-keys.json";
import { Problem } from "./language.js";
import deployment from "../../../deployment.json";
import { runAttack, type AttackEvent, type AttackResult } from "./attack.js";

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

/** The policy's own word for a refusal, with the transaction if it got as far as the ledger. */
export type Theft = { paid: string } | { refusal: string; hash?: string };

const STROOPS = 10_000_000n;

/** A visitor's own try with the key stolen in their run. The answer is the contract's. */
export async function tryToSteal(run: AttackResult, to: string, sum: string): Promise<Theft> {
  const recipient = to.trim();
  if (!StrKey.isValidEd25519PublicKey(recipient) && !StrKey.isValidContract(recipient)) {
    throw new Problem("This is not a Stellar address. It starts with G or C and has 56 characters.");
  }
  const [, whole, decimals = ""] = /^(\d+)(?:\.(\d{1,7}))?$/.exec(sum.trim()) ?? [];
  const amount = whole ? BigInt(whole) * STROOPS + BigInt(decimals.padEnd(7, "0")) : 0n;
  if (amount === 0n) throw new Problem("Enter an amount above 0, with at most 7 decimals.");
  // The token itself refuses these two before the vault is asked, and that would prove nothing.
  const { balanceEntry } = await server.getSACBalance(run.vault, Asset.native(), TESTNET.networkPassphrase);
  if (amount > BigInt(balanceEntry?.amount ?? 0)) throw new Problem("The vault does not hold that much.");
  if (recipient.startsWith("G")) await requireAccount(recipient);

  const refused = ({ errors }: { errors: number[] }, hash?: string): Theft => {
    const name = errors.map((code) => policyContract.Errors[code as 1]?.message).find(Boolean);
    return { refusal: name ?? errors.join(", "), ...(hash && { hash }) };
  };
  try {
    const receipt = await run.steal(recipient, amount);
    return receipt.succeeded ? { paid: receipt.hash } : refused(receipt, receipt.hash);
  } catch (error) {
    if (error instanceof CallRefused && error.errors.length) return refused(error);
    throw error;
  }
}

async function requireAccount(address: string): Promise<void> {
  try {
    await server.getAccount(address);
  } catch (error) {
    if (!/not found/i.test((error as Error).message)) throw error;
    throw new Problem("This account does not exist on testnet.");
  }
}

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
