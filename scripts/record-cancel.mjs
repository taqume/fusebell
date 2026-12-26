// Records what a cancelled payment is worth to a thief: signed while it was valid, refused after.
//   npm run evidence:cancel
// Uses the main deployment with a new account, whose queue waits 15 seconds instead of 24 hours.
// Writes the transactions to docs/evidence.json.
import { readFileSync, writeFileSync } from "node:fs";
import {
  CallRefused,
  TESTNET,
  cancelPayment,
  fromHex,
  policy as policyContract,
  prepareVaultCall,
  queuePayment,
  readQueue,
  renewVault,
  submit,
  transfer,
  vaultArguments,
} from "@fusebell/core";
import { Keypair } from "@stellar/stellar-sdk/base";
import { create, createAccounts, explorer, send, server, xlm } from "./lib/testnet.mjs";

const QUEUE_DELAY = 15;
const FILE = new URL("../docs/evidence.json", import.meta.url);

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1_000));
const { deviceVerifier, policy, registry, token, vaultWasm } = read("../deployment.json");
const { team } = read("../docs/evidence.json");

// The user's first device is stolen: the thief has a copy of its key.
const [user, thief] = await createAccounts(2);
const secondDevice = Keypair.random();
const first = { kind: "delegated", address: user.publicKey(), sign: user };
const second = {
  kind: "external",
  verifier: deviceVerifier,
  key: secondDevice.rawPublicKey(),
  sign: (digest) => secondDevice.sign(digest),
};
const { sequence: since } = await server.getLatestLedger();
const settings = {
  registry,
  packages: [{ name: "@stellar/stellar-sdk", owner: team }],
  token,
  recipients: [],
  dailyLimit: xlm(100),
  queueDelay: QUEUE_DELAY,
};
const { address: vault } = await create(
  user,
  fromHex(vaultWasm),
  vaultArguments({ signers: [first, second], policy, settings }),
);
await send(user, transfer(token, { from: user.publicKey(), to: vault, amount: xlm(5_000) }));

const prepare = async (source, operation, signers) => {
  const call = { vault, source: source.publicKey(), operation, signers };
  const transaction = await prepareVaultCall(server, TESTNET.networkPassphrase, call);
  transaction.sign(source);
  return transaction;
};
const transactions = {};
const record = (name, hash) => {
  transactions[name] = hash;
  console.log(name.padEnd(16), explorer.transaction(hash));
};
const run = async (name, ...order) => {
  const { succeeded, hash } = await submit(server, await prepare(...order));
  if (!succeeded) throw new Error(`${name} failed: ${explorer.transaction(hash)}`);
  record(name, hash);
};
const namesOf = (errors) => errors.map((code) => policyContract.Errors[code]?.message);
const expectQueue = async (...amounts) => {
  const queue = await readQueue(server, policy, vault, since);
  const found = queue.map(({ amount }) => amount).sort();
  if (String(found) !== String(amounts)) throw new Error(`The queue holds ${found}, not ${amounts}`);
};

const theft = (amount) => ({ to: thief.publicKey(), amount: xlm(amount) });
const [one, other] = [theft(1_000), theft(3_000)];
const pay = (payment) => transfer(token, { from: vault, ...payment });
/** Preparing runs the vault's rules, so this fails unless the thief could send it right now. */
const prepareTheft = (payment) => prepare(thief, pay(payment), [first]);
const expectRefused = async (name, transaction) => {
  const { succeeded, hash, errors } = await submit(server, transaction);
  if (succeeded || !namesOf(errors).includes("NotQueued")) {
    throw new Error(`Not refused as expected: ${explorer.transaction(hash)}`);
  }
  record(name, hash);
};

await run("queued", thief, queuePayment(vault, policy, one), [first]);
await run("queuedOther", thief, queuePayment(vault, policy, other), [first]);
await sleep(QUEUE_DELAY + 5);
await expectQueue(one.amount, other.amount);

const cancel = cancelPayment(vault, policy, one);
const alone = await prepare(user, cancel, [first]).catch((error) => error);
if (!(alone instanceof CallRefused) || !namesOf(alone.errors).includes("SecondDeviceRequired")) {
  throw new Error("One device was enough to cancel");
}
let stolen = await prepareTheft(one);
await run("cancelled", user, cancel, [first, second]);
await expectRefused("refused", stolen);
await expectQueue(other.amount);

stolen = await prepareTheft(other);
await run("cancelledAll", user, renewVault(vault, policy), [first, second]);
await expectRefused("refusedOther", stolen);
await expectQueue();

const evidence = read("../docs/evidence.json");
evidence.cancelled = { vault, recordedAt: new Date().toISOString(), transactions };
writeFileSync(FILE, `${JSON.stringify(evidence, null, 2)}\n`);
