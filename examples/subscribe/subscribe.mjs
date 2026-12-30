// Subscribes an existing OpenZeppelin smart account to Fusebell, on Stellar testnet.
//   npm run example:subscribe      takes about a minute, needs no key. `-- --yes` asks nothing
// The account starts with one device, no policy and an old rule. `subscribe` is the integration.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import {
  CallRefused,
  DeviceRefused,
  TESTNET,
  createServer,
  explainRefusal,
  fromHex,
  invoke,
  previewPayment,
  prepareVaultCall,
  requestTestMoney,
  signerScVal,
  submit,
  subscribe,
  transfer,
} from "@fusebell/core"; // `fusebell/core` in your wallet, from the npm package `fusebell`
import { Address, Contract, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";
import { softwarePasskey } from "../../scripts/lib/passkey.mjs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const deployment = read("../../deployment.json");
/** The record to follow: a package, and the team that registered it with `fusebell init`. */
const { packages } = read("../../docs/evidence.json");
const xlm = (amount) => BigInt(amount) * 10_000_000n;

const server = createServer(TESTNET);
const { networkPassphrase } = TESTNET;
const user = Keypair.random();
const phone = Keypair.random();
const shop = Keypair.random();
await Promise.all([user, shop].map((key) => requestTestMoney(server, key.publicKey())));

const first = { kind: "delegated", address: user.publicKey(), sign: user };
// In a wallet this is a passkey. A passkey verifier accepts the passkeys of one site only, and
// `deployment.passkeyVerifier` belongs to our approval page. `npx fusebell verifier <host>` creates
// the one for yours.
const second = {
  kind: "external",
  verifier: deployment.deviceVerifier,
  key: phone.rawPublicKey(),
  sign: (digest) => phone.sign(digest),
};

const account = await createAccount();
console.log("account".padEnd(18), `https://stellar.expert/explorer/testnet/contract/${account}`);

// A forgotten rule: whoever holds the first device can name it and pay past every policy on rule 0.
const OLD_RULE = 1;
await send("old rule", [first], addRule("old phone"));
const pay = (amount) => transfer(deployment.token, { from: account, to: shop.publicKey(), amount });
await send("pay 100", [first], pay(xlm(100)), OLD_RULE);

const connection = {
  server,
  networkPassphrase,
  account,
  source: user.publicKey(), // only pays the network fees
  send: (transaction) => sendAs(user, transaction),
};
const options = {
  deployment,
  settings: {
    registry: deployment.registry,
    packages: packages.slice(0, 1),
    token: deployment.token,
    recipients: [],
    dailyLimit: xlm(100),
    queueDelay: 86_400,
  },
  signers: [first],
  review: askOwner,
};

// A second device that cannot sign would lock the account for good, so `subscribe` tries it first.
const wrong = softwarePasskey(deployment.passkeyVerifier, "another.example");
await subscribe(connection, { ...options, newSigner: wrong }).then(
  () => Promise.reject(new Error("A passkey of another site was added")),
  (error) => {
    if (!(error instanceof DeviceRefused)) throw error;
    console.log("wrong passkey".padEnd(18), error.refusal.text);
  },
);

// Adds the second device, closes old rules with both, and adds the policy.
const { allowances } = await subscribe(connection, { ...options, newSigner: second });
console.log("subscribed".padEnd(18), `${allowances.length} allowances are left`);

// The account now follows the rules: small payments with one device, large ones with two.
const payment = (amount) => ({ to: shop.publicKey(), amount });
for (const amount of [10, 500]) {
  const { devices } = await previewPayment(connection, payment(xlm(amount)), deployment);
  console.log(`preview ${amount}`.padEnd(18), `needs ${devices} device${devices === 1 ? "" : "s"}`);
}
await send("pay 10", [first], pay(xlm(10)));
await refused("pay 500", "NotQueued", pay(xlm(500)));
await refused("pay 100, old rule", "ContextRuleNotFound", pay(xlm(100)), OLD_RULE);
await refused("add a rule", "SecondDeviceRequired", addRule("new phone"));
await send("pay 500", [first, second], pay(xlm(500)));

/** Shows what would remain a way around the policy, and waits for a yes. */
async function askOwner({ rules, allowances }) {
  for (const { id, name } of rules) console.log(`Your devices could be avoided through rule ${id} "${name}"`);
  for (const { spender, amount } of allowances) {
    console.log(`${spender} may withdraw ${amount / xlm(1)} XLM without any device`);
  }
  const decide = (close) => ({ close, withdraw: close ? allowances : [] });
  if (process.argv.includes("--yes")) return decide(true);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Without a terminal nobody can answer, and the end of the input counts as a no.
  const closed = new Promise((resolve) => terminal.once("close", () => resolve("")));
  const answer = await Promise.race([terminal.question("Close them with both devices? (y/N) "), closed]);
  terminal.close();
  return decide(/^y(es)?$/i.test(answer.trim()));
}

/** A rule that lets the first device do everything. */
function addRule(name) {
  return new Contract(account).call(
    "add_context_rule",
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Default")]),
    nativeToScVal(name, { type: "string" }),
    xdr.ScVal.scvVoid(),
    xdr.ScVal.scvVec([signerScVal(first)]),
    xdr.ScVal.scvMap([]),
  );
}

/** Tries a call with the first device alone and expects this refusal. */
async function refused(name, reason, operation, rule) {
  const error = await send(name, [first], operation, rule).catch((error) => error);
  if (!(error instanceof CallRefused)) throw new Error(`One device could ${name}`, { cause: error });
  if (explainRefusal(error, deployment).name !== reason) throw error;
  console.log(name.padEnd(18), `refused with one device: ${reason}`);
}

/** Stands for the account your users already have. */
async function createAccount() {
  const operation = Operation.createCustomContract({
    address: Address.fromString(user.publicKey()),
    wasmHash: fromHex(deployment.vaultWasm),
    constructorArgs: [xdr.ScVal.scvVec([signerScVal(first)]), xdr.ScVal.scvMap([])],
    salt: crypto.getRandomValues(new Uint8Array(32)),
  });
  const { returnValue } = await invoke(server, networkPassphrase, user, operation);
  const deposit = { from: user.publicKey(), to: returnValue, amount: xlm(1_000) };
  await invoke(server, networkPassphrase, user, transfer(deployment.token, deposit));
  return returnValue;
}

/** `signers` approve the call, and `user` only pays the network fee. */
async function send(name, signers, operation, rule) {
  const call = { vault: account, source: user.publicKey(), operation, signers, rule };
  const transaction = await prepareVaultCall(server, networkPassphrase, call);
  const { succeeded, hash } = await sendAs(user, transaction);
  if (!succeeded) throw new Error(`${name} failed: ${linkTo(hash)}`);
  console.log(name.padEnd(18), linkTo(hash));
}

function sendAs(source, transaction) {
  transaction.sign(source);
  return submit(server, transaction);
}

function linkTo(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
