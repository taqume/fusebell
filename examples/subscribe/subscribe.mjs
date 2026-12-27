// Subscribes an existing OpenZeppelin smart account to Fusebell, on Stellar testnet.
//   npm run example:subscribe      takes about half a minute, needs no key
// The account starts like any other: one device, no policy. Steps 1 to 3 are the integration.
import { readFileSync } from "node:fs";
import {
  CallRefused,
  TESTNET,
  addPolicy,
  addSigner,
  checkOtherRules,
  createServer,
  fromHex,
  invoke,
  policy as policyContract,
  prepareVaultCall,
  requestTestMoney,
  signerScVal,
  submit,
  transfer,
} from "@fusebell/core";
import { Address, Keypair, Operation, xdr } from "@stellar/stellar-sdk/base";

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
// In a wallet this is a passkey, checked by `deployment.passkeyVerifier`.
const second = {
  kind: "external",
  verifier: deployment.deviceVerifier,
  key: phone.rawPublicKey(),
  sign: (digest) => phone.sign(digest),
};

const account = await createAccount();
console.log("account     ", `https://stellar.expert/explorer/testnet/contract/${account}`);

// 1. A second device. Until now, the first one decides alone.
await send("add device", [first], addSigner(account, second));

// 2. No other rule of the account may pay with one device. Throws and names the rule if one could.
await checkOtherRules(server, account, deployment);

// 3. The policy. From here on it decides how many devices a payment needs.
const settings = {
  registry: deployment.registry,
  packages: packages.slice(0, 1),
  token: deployment.token,
  recipients: [],
  dailyLimit: xlm(100),
  queueDelay: 86_400,
};
await send("add policy", [first, second], addPolicy(account, deployment.policy, settings));

// The account now follows the rules: small payments with one device, large ones with two.
const pay = (amount) => transfer(deployment.token, { from: account, to: shop.publicKey(), amount });
await send("pay 10", [first], pay(xlm(10)));
const refusal = await send("pay 500", [first], pay(xlm(500))).catch((error) => error);
if (!(refusal instanceof CallRefused)) throw new Error("One device paid 500 XLM", { cause: refusal });
const reason = refusal.errors.map((code) => policyContract.Errors[code]?.message).find(Boolean);
if (reason !== "NotQueued") throw refusal;
console.log("pay 500     ", `refused with one device: ${reason}`);
await send("pay 500", [first, second], pay(xlm(500)));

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
async function send(name, signers, operation) {
  const call = { vault: account, source: user.publicKey(), operation, signers };
  const transaction = await prepareVaultCall(server, networkPassphrase, call);
  transaction.sign(user);
  const { succeeded, hash } = await submit(server, transaction);
  const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
  if (!succeeded) throw new Error(`${name} failed: ${link}`);
  console.log(name.padEnd(12), link);
}
