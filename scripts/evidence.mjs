// Runs the attack once on the main registry, with the real waiting times, and writes the
// transactions to docs/evidence.json. Takes about 35 minutes, most of it the challenge window.
// After an error, run it again: it goes on with the first unfinished step.
//   npm run evidence
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  TESTNET,
  buildBaseline,
  fromHex,
  getPackage,
  nextLedger,
  readRecord,
  requestTestMoney,
  sealHash,
  transfer,
  utf8,
} from "@fusebell/core";
import { Keypair } from "@stellar/stellar-sdk/base";
import { createTeam } from "../packages/cli/src/team.js";
import { runAttack } from "../apps/demo/build/attack.js";
import { builtReleases } from "./lib/evidence.mjs";
import { MEMBERS, WATCHERS, loadIdentity } from "./lib/identity.mjs";
import { connectRegistry } from "./lib/registry.mjs";
import { XLM, explorer, send, server, xlm } from "./lib/testnet.mjs";

const WINDOW = 1_800;
const BOUNTY = xlm(50);
const FILE = new URL("../docs/evidence.json", import.meta.url);

const read = (url) => JSON.parse(readFileSync(url, "utf8"));
const deployment = read(new URL("../deployment.json", import.meta.url));
const { before, repository, ...release } = read(
  new URL("../apps/demo/data/nx-devkit-21.5.0.json", import.meta.url),
);
const hijacked = { ...release, repository, signature: fromHex(release.signature) };
const healthy = builtReleases().find(({ name }) => name === "@stellar/stellar-sdk");

const { registry } = deployment;
const saved = existsSync(FILE) ? read(FILE) : {};
/**
 * A new registry starts over, with the same team, whose guard versions are on npm. What the last
 * one proved is kept. Within one registry, a finished step is not repeated.
 */
const evidence = saved.registry === registry ? saved : startOver();
function startOver() {
  const { registry: last, policy, demoVault, transactions, recordedAt, ownPackage, otherRepository } = saved;
  // The queue belongs to the account policy, which may still be the same contract.
  const samePolicy = policy === deployment.policy;
  const cancelled = samePolicy ? undefined : saved.cancelled;
  const kept = {
    registry: last,
    policy,
    demoVault,
    transactions,
    recordedAt,
    ownPackage,
    otherRepository,
    cancelled,
  };
  return {
    registry,
    policy: deployment.policy,
    transactions: {},
    team: saved.team,
    incidents: saved.incidents ?? [],
    measured: saved.measured,
    links: saved.links,
    // Names its own registry. A new run of `npm run evidence:own` replaces it.
    ownPackage: saved.ownPackage,
    cancelled: samePolicy ? saved.cancelled : undefined,
    earlier: last ? [...(saved.earlier ?? []), kept] : [],
  };
}
const save = () => writeFileSync(FILE, `${JSON.stringify(evidence, null, 2)}\n`);
const note = (name, hash) => {
  evidence.transactions[name] = hash;
  save();
  console.log(name.padEnd(12), explorer.transaction(hash));
};

const members = MEMBERS.map(loadIdentity);
const watchers = WATCHERS.map(loadIdentity);
const fundOnce = async (key) => {
  if (!(await server.getAccount(key.publicKey()).catch(() => null))) {
    await requestTestMoney(server, key.publicKey());
  }
};
await Promise.all([...members, ...watchers].map(fundOnce));

const { call, teamCall: callAsTeam } = connectRegistry(registry);
const teamCall = (method, args) => callAsTeam(evidence.team, members, method, args);
const recordOf = ({ name }) => ({ name: utf8(name), owner: evidence.team });
const stateOf = ({ name }) => readRecord(server, registry, { name, owner: evidence.team });

/** Watches a package as if `left` were not published yet, because the run is about that release. */
async function watch({ name, repository, version: left }) {
  const record = recordOf({ name });
  if (!(await stateOf({ name }))) {
    const { allVersions } = await getPackage(name, { fresh: true });
    const baseline = buildBaseline(allVersions.filter((version) => version !== left));
    await teamCall("watch", {
      ...record,
      repository: utf8(repository),
      baseline,
      fee: BOUNTY,
      window: BigInt(WINDOW),
    });
  }
  const { pot, count } = await stateOf({ name });
  if (pot === 0n && count === 0) await teamCall("fund", { ...record, amount: 4n * BOUNTY });
}

async function falseClaim() {
  const liar = Keypair.random();
  await requestTestMoney(server, liar.publicKey());
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const { name, version, integrity, signature } = healthy;
  const parties = { owner: evidence.team, hunter: liar.publicKey() };
  const hash = sealHash({ name, version, signature, ...parties, salt });
  const { ledger } = await call(liar, "seal", { hash });
  await nextLedger(server, ledger);
  const claim = await call(liar, "accuse", {
    ...recordOf(healthy),
    version: utf8(version),
    integrity: utf8(integrity),
    signature,
    hunter: liar.publicKey(),
    salt,
    key_index: 0,
  });
  note("falseClaim", claim.hash);
}

async function refuteFalseClaim() {
  const refuted = await call(watchers[1], "refute", {
    ...recordOf(healthy),
    version: utf8(healthy.version),
    proof: healthy.proof,
    to: watchers[1].publicKey(),
  });
  note("refuted", refuted.hash);
}

async function attack() {
  if (evidence.transactions.claimed) {
    throw new Error(
      "The attack stopped after its claim, and a release counts only once per registry. " +
        "Run npm run deploy, then start over.",
    );
  }
  const { vault, events } = await runAttack({
    network: TESTNET,
    deployment,
    registry,
    release: hijacked,
    before,
    repository,
    window: WINDOW,
    owner: evidence.team,
    hunter: watchers[0],
    onEvent: ({ step, hash }) => note(step, hash),
  });
  evidence.demoVault = vault;
  const { name, version } = hijacked;
  const { at, hash } = events.at(-1);
  evidence.incidents = [...(evidence.incidents ?? []), { registry, package: name, version, at, hash }];
  save();
}

if (!evidence.team) {
  evidence.team = await createTeam(members[0], members.map((member) => member.publicKey()));
  const deposit = { from: members[0].publicKey(), to: evidence.team, amount: xlm(2_000) };
  await send(members[0], transfer(XLM, deposit));
}
// The gate and the demo package read these addresses from their own files.
const PROJECTS = ["fusebell.json", "packages/cli/fusebell.json", "examples/demo-wallet/fusebell.json"];
for (const path of PROJECTS) {
  const url = new URL(`../${path}`, import.meta.url);
  const project = { ...read(url), registry, team: evidence.team };
  project.watchers = watchers.map((key) => key.publicKey());
  writeFileSync(url, `${JSON.stringify(project, null, 2)}\n`);
}
evidence.packages ??= [{ name: healthy.name, owner: evidence.team }];
evidence.watchers = watchers.map((key, i) => ({
  name: ["Vercel, every minute", "GitHub Actions, every five minutes"][i],
  address: key.publicKey(),
}));
save();
await watch(hijacked);
await watch(healthy);
const { transactions } = evidence;
const lie = async () => {
  if (!transactions.falseClaim) await falseClaim();
  if (!transactions.refuted) await refuteFalseClaim();
};
await Promise.all([lie(), transactions.settled ? null : attack()]);
// The incident is on record, so the team closes it. Its count stays.
if ((await stateOf(hijacked)).open) await teamCall("clear", recordOf(hijacked));
evidence.recordedAt ??= new Date().toISOString();
save();
