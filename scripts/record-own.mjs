// Records what happens when our own npm package gets a release that nobody approved: a hosted
// watcher proves it, and an account that follows the package stops trusting one device.
//   npm run evidence:own -- <version>
//   npm run evidence:own -- <version> --time    only how long the watcher took, without an account
// Start it first, then publish that version. It waits up to twelve hours and writes the result to
// docs/evidence.json. It never reports the release itself.
import { readFileSync, writeFileSync } from "node:fs";
import {
  TESTNET,
  fromHex,
  getPackage,
  policy as policyContract,
  prepareVaultCall,
  readRecord,
  readReleases,
  renewVault,
  sealHash,
  submit,
  toHex,
  transfer,
  utf8,
  vaultArguments,
} from "@fusebell/core";
import { Keypair, scValToNative } from "@stellar/stellar-sdk/base";
import { MEMBERS, loadIdentity } from "./lib/identity.mjs";
import { connectRegistry } from "./lib/registry.mjs";
import { create, createAccounts, explorer, send, server, xlm } from "./lib/testnet.mjs";

const NAME = "fusebell-demo-wallet";
const FILE = new URL("../docs/evidence.json", import.meta.url);
const PATIENCE_MS = 12 * 3_600_000;
const POLL_MS = 2_000;
/** A signed transfer is valid for two minutes. This one is always ready to be sent. */
const RENEW_THEFT_MS = 60_000;
const LEDGERS_BEFORE = 200;
/** Position of these arguments in `report`. */
const HUNTER = 5;
const SALT = 6;

const { networkPassphrase } = TESTNET;
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const [version, option] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || (option && option !== "--time")) {
  throw new Error("Usage: npm run evidence:own -- <version> [--time]");
}
const deployment = read("../deployment.json");
const { team } = read("../docs/evidence.json");
const { registry } = deployment;
const ref = { name: NAME, owner: team };
const stateOf = async () => (await readReleases(server, registry, ref, [version])).get(version);
const members = MEMBERS.map(loadIdentity);
const { teamCall } = connectRegistry(registry);

if ((await stateOf()).violation) throw new Error(`${version} is on record already`);
if ((await readRecord(server, registry, ref)).open) throw new Error("An incident is open");

if (option) {
  console.log(`Ready. Publish ${NAME}@${version} now.`);
  await waitForReport();
  const report = await findReport();
  const { hash } = await clear();
  await save(report, hash);
  process.exit();
}

// The user's first device is stolen: the thief has a copy of its key.
const [user, thief, landlord] = await createAccounts(3);
const secondDevice = Keypair.random();
const first = { kind: "delegated", address: user.publicKey(), sign: user };
const second = {
  kind: "external",
  verifier: deployment.deviceVerifier,
  key: secondDevice.rawPublicKey(),
  sign: (digest) => secondDevice.sign(digest),
};
const { policy, token } = deployment;
const { address: vault } = await create(
  user,
  fromHex(deployment.vaultWasm),
  vaultArguments({
    signers: [first, second],
    policy,
    settings: {
      registry,
      packages: [ref],
      token,
      recipients: [landlord.publicKey()],
      dailyLimit: xlm(100),
      queueDelay: 86_400,
    },
  }),
);
await send(user, transfer(token, { from: user.publicKey(), to: vault, amount: xlm(1_000) }));

const prepare = async (source, operation, signers) => {
  const call = { vault, source: source.publicKey(), operation, signers };
  const transaction = await prepareVaultCall(server, networkPassphrase, call);
  transaction.sign(source);
  return transaction;
};
const run = async (name, ...order) => {
  const { succeeded, hash } = await submit(server, await prepare(...order));
  if (!succeeded) throw new Error(`${name} failed: ${explorer.transaction(hash)}`);
  console.log(name.padEnd(10), explorer.transaction(hash));
  return hash;
};
const pay = (to, amount) => transfer(token, { from: vault, to: to.publicKey(), amount: xlm(amount) });

const account = { vault, before: await run("before", user, pay(thief, 10), [first]) };
console.log(`Ready. Publish ${NAME}@${version} now.`);

let theft;
let preparedAt = 0;
await waitForReport(async () => {
  if (Date.now() - preparedAt < RENEW_THEFT_MS) return;
  theft = (await prepare(thief, pay(thief, 50), [first]).catch(() => null)) ?? theft;
  preparedAt = Date.now();
});

const refused = await submit(server, theft);
console.log("refused".padEnd(10), explorer.transaction(refused.hash));
const names = refused.errors.map((code) => policyContract.Errors[code]?.message);
if (refused.succeeded || !names.includes("Incident")) throw new Error(`Not refused: ${names}`);
account.refused = refused.hash;
account.refusedAt = refused.closedAt.toISOString();
account.rent = await run("rent", user, pay(landlord, 200), [first]);

const report = await findReport();
const cleared = await clear();
const { count } = await readRecord(server, registry, ref);
account.unlocked = await run("unlocked", user, renewVault(vault, policy, count), [first, second]);
account.after = await run("after", user, pay(thief, 10), [first]);

await save(report, cleared.hash, account);

/** Returns once the registry holds the release as a violation. Between two looks it runs `meanwhile`. */
async function waitForReport(meanwhile = () => {}) {
  for (const start = Date.now(); ; await sleep(POLL_MS)) {
    if (Date.now() - start > PATIENCE_MS) throw new Error("No report in time");
    // One failed request must not end the run, because the release happens only once.
    const reported = await stateOf().catch(() => null);
    if (reported?.violation) return;
    await meanwhile();
  }
}

/** The count of the incidents stays. */
function clear() {
  return teamCall(team, members, "clear", { name: utf8(NAME), owner: team });
}

/** Every release that was measured on this registry goes on the list, whatever it took. */
async function save(report, cleared, account) {
  const { releases } = await getPackage(NAME, { fresh: true });
  const release = releases.find((candidate) => candidate.version === version);
  const seconds = Math.round((report.at - release.publishedAt) / 1_000);
  const caught = {
    registry,
    ...ref,
    version,
    integrity: release.integrity,
    signature: toHex(release.signatures[0].raw),
    hunter: report.hunter,
    seal: report.seal.hash,
    transaction: report.hash,
    cleared,
    publishedAt: release.publishedAt.toISOString(),
    sealedAt: report.seal.at.toISOString(),
    reportedAt: report.at.toISOString(),
    seconds,
  };
  const evidence = read("../docs/evidence.json");
  if (account) evidence.ownPackage = { ...caught, account };
  const before = (evidence.catches ?? []).filter((one) => one.registry === registry);
  evidence.catches = [...before, caught];
  evidence.incidents.push({
    registry,
    package: NAME,
    version,
    at: report.at.toISOString(),
    hash: report.hash,
  });
  writeFileSync(FILE, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`Reported by ${report.hunter}, ${seconds} seconds after npm published it`);
}

/** Reads who reported the release, and when the same hunter had sealed the evidence. */
async function findReport() {
  const { sequence } = await server.getLatestLedger();
  const { events } = await server.getEvents({
    startLedger: sequence - LEDGERS_BEFORE,
    filters: [{ type: "contract", contractIds: [registry] }],
    limit: 1_000,
  });
  const found = events.map((event) => ({
    hash: event.txHash,
    at: new Date(event.ledgerClosedAt),
    topics: event.topic.map(scValToNative),
    data: scValToNative(event.value),
  }));
  const isReport = ({ topics, data }) =>
    topics[0] === "reported" && Buffer.from(data.version).toString() === version;
  const { hash, at } = found.find(isReport);
  const { envelopeXdr } = await server.getTransaction(hash);
  const { hostFunction } = envelopeXdr.v1.tx.operations[0].body.invokeHostFunctionOp;
  const args = hostFunction.invokeContract.args.map((arg) => scValToNative(arg));
  const [hunter, salt] = [args[HUNTER], args[SALT]];
  const { releases } = await getPackage(NAME, { fresh: true });
  const [{ raw: signature }] = releases.find((r) => r.version === version).signatures;
  const sealed = toHex(sealHash({ ...ref, version, signature, hunter, salt }));
  const seal = found.find(({ topics }) => topics[0] === "sealed" && toHex(topics[1]) === sealed);
  return { hash, at, hunter, seal };
}
