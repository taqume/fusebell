// Tries what wallets get from `fusebell/core` on Stellar testnet, with fresh accounts and the
// committed contracts.
//   npm run test:library      about a minute and a half, needs no key
import assert from "node:assert/strict";
import {
  CallRefused,
  DeviceRefused,
  OpenRules,
  TESTNET,
  UnknownDevices,
  addSigner,
  buildBaseline,
  explainRefusal,
  previewPayment,
  readAccount,
  readAllowances,
  readRules,
  registry as registryContract,
  renewVault,
  replaceSigner,
  sendAccountCall,
  sendCall,
  signerScVal,
  submit,
  subscribe,
  transfer,
  utf8,
} from "@fusebell/core";
import { Address, Contract, Keypair, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";
import { currentNpmKey } from "./lib/evidence.mjs";
import { softwarePasskey } from "./lib/passkey.mjs";
import { XLM, create, createAccounts, explorer, send, server, upload, xlm } from "./lib/testnet.mjs";

const HOST = "wallet.example";
const address = (value) => Address.fromString(value).toScVal();
const u32 = (value) => nativeToScVal(value, { type: "u32" });
const i128 = (value) => nativeToScVal(value, { type: "i128" });
const u64 = (value) => nativeToScVal(value, { type: "u64" });

const [team, user, payer, otherPayer, thief, shop] = await createAccounts(6);

async function deploy() {
  // Each source sends one transaction at a time.
  const [registry, policy, [vaultWasm, passkeyVerifier]] = await Promise.all([
    upload(team, "registry").then(({ wasmHash }) =>
      create(team, wasmHash, [
        nativeToScVal(currentNpmKey()),
        nativeToScVal(softwarePasskey("", HOST).key),
        address(XLM),
        ...[5n, 20n, 86_400n].map(u64),
      ]),
    ),
    upload(user, "policy").then(({ wasmHash }) => create(user, wasmHash, [])),
    upload(payer, "vault").then(async ({ wasmHash }) => {
      const verifier = await upload(payer, "verifier_passkey");
      return [wasmHash, await create(payer, verifier.wasmHash, [nativeToScVal(hash(utf8(HOST)))])];
    }),
  ]);
  return {
    vaultWasm,
    deployment: {
      registry: registry.address,
      policy: policy.address,
      token: XLM,
      passkeyVerifier: passkeyVerifier.address,
    },
  };
}

const { vaultWasm, deployment } = await deploy();
const NAME = "library-demo";
const record = { name: utf8(NAME), owner: team.publicKey() };
await callRegistry("watch", {
  ...record,
  repository: utf8("1"),
  baseline: buildBaseline(["1.0.0"]),
  fee: xlm(1),
  window: 1_800n,
});
await callRegistry("guards", { ...record, list: [team.publicKey()] });

const first = { kind: "delegated", address: user.publicKey(), sign: user };
const second = softwarePasskey(deployment.passkeyVerifier, HOST);
const settings = {
  registry: deployment.registry,
  packages: [{ name: NAME, owner: team.publicKey() }],
  token: XLM,
  recipients: [],
  dailyLimit: xlm(100),
  queueDelay: 60,
};

/** The account a wallet's user already has: one device, no policy. */
async function createAccount(payer) {
  const args = [xdr.ScVal.scvVec([signerScVal(first)]), xdr.ScVal.scvMap([])];
  const { address: account } = await create(payer, vaultWasm, args);
  await send(payer, transfer(XLM, { from: payer.publicKey(), to: account, amount: xlm(1_000) }));
  return {
    server,
    networkPassphrase: TESTNET.networkPassphrase,
    account,
    source: payer.publicKey(),
    send: (transaction) => {
      transaction.sign(payer);
      return submit(server, transaction);
    },
  };
}

const connection = await createAccount(payer);
const { account } = connection;
const pay = (amount, to = shop.publicKey()) => transfer(XLM, { from: account, to, amount: xlm(amount) });
const signersOf = async () => (await readRules(server, account)).rules[0].signers.length;
const fails = async (promise, type) => {
  const error = await promise.then(() => null, (error) => error);
  assert.ok(error instanceof type, `expected ${type.name}, got ${error?.stack}`);
  return error;
};
console.log(`account  ${explorer.contract(account)}\n`);

const options = { deployment, settings, signers: [first], newSigner: second, spenders: [] };
const refuse = () => assert.fail("nothing to review was expected");

/** On an account of its own, so that the other steps need not wait. */
async function tryOtherAccount() {
  const other = await createAccount(otherPayer);
  await step("a call with a transfer inside names the rule for both", async () => {
    const own = { name: utf8("of-an-account"), owner: other.account };
    const call = (method, ...args) =>
      new Contract(deployment.registry).call(method, nativeToScVal(own.name), address(other.account), ...args);
    const watch = call(
      "watch",
      nativeToScVal(utf8("1")),
      nativeToScVal(buildBaseline(["1.0.0"])),
      i128(xlm(1)),
      u64(1_800n),
    );
    await sendAccountCall(other, watch, [first]);
    await sendAccountCall(other, call("fund", i128(xlm(1))), [first]);
  });
  await step("a stranger on the main rule stops a subscription", async () => {
    const unknown = softwarePasskey(deployment.passkeyVerifier, HOST);
    await sendAccountCall(other, addSigner(other.account, unknown), [first]);
    await fails(subscribe(other, { ...options, review: refuse }), UnknownDevices);
  });
}
const others = tryOtherAccount();

await step("a passkey of another site is refused before the account changes", async () => {
  const wrong = softwarePasskey(deployment.passkeyVerifier, "another.example");
  const { refusal } = await fails(subscribe(connection, { ...options, newSigner: wrong, review: refuse }), DeviceRefused);
  assert.equal(refusal.contract, "verifier");
  assert.equal(refusal.name, "WrongRelyingParty");
  assert.equal(await signersOf(), 1);
  await sendAccountCall(connection, pay(1), [first]);
  return refusal.text;
});

await step("an account that cannot sign is refused too", async () => {
  const stranger = { kind: "delegated", address: shop.publicKey(), sign: thief };
  await fails(subscribe(connection, { ...options, newSigner: stranger, review: refuse }), Error);
  assert.equal(await signersOf(), 1);
});

await step("allowances of the last days are found", async () => {
  const until = (await server.getLatestLedger()).sequence + 100_000;
  await sendAccountCall(connection, approve(thief.publicKey(), xlm(50), until), [first]);
  const { found } = await readAllowances(server, XLM, account);
  assert.deepEqual(found, [{ spender: thief.publicKey(), amount: xlm(50), until }]);
});

await step("subscribe shows an open rule and an allowance, and closes both", async () => {
  await sendAccountCall(connection, addRule("both keys", [first, { kind: "delegated", address: thief.publicKey() }]), [first]);
  let seen;
  await fails(
    subscribe(connection, { ...options, review: (found) => ((seen = found), { close: false, withdraw: [] }) }),
    OpenRules,
  );
  assert.deepEqual(seen.rules.map(({ id }) => id), [1]);
  assert.deepEqual(seen.allowances.map(({ spender }) => spender), [thief.publicKey()]);
  assert.equal(await signersOf(), 2);
  // The same call again does what is missing.
  const { allowances } = await subscribe(connection, {
    ...options,
    review: ({ allowances }) => ({ close: true, withdraw: allowances }),
  });
  assert.deepEqual(allowances, []);
  assert.equal((await readRules(server, account)).rules.length, 1);
});

const preview = (amount, to = shop.publicKey()) =>
  previewPayment(connection, { to, amount: xlm(amount) }, deployment);

await step("the preview agrees with the account", async () => {
  assert.deepEqual(await preview(10), { devices: 1, refusal: null });
  await sendAccountCall(connection, pay(10), [first]);
  const large = await preview(500);
  assert.equal(large.devices, 2);
  assert.equal(large.refusal.name, "NotQueued");
  const refused = await fails(sendAccountCall(connection, pay(500), [first]), CallRefused);
  assert.deepEqual(explainRefusal(refused, deployment), large.refusal);
  const poor = await preview(5_000);
  assert.equal(poor.devices, null);
  assert.equal(poor.refusal.name, "BalanceTooLow");
  const state = await readAccount(server, { policy: deployment.policy, account });
  assert.equal(state.locked, false);
  assert.equal(state.limitLeft, xlm(90));
  assert.equal(state.signers.length, 2);
});

await step("a lost device is replaced by one that works", async () => {
  const backup = softwarePasskey(deployment.passkeyVerifier, HOST);
  const wrong = softwarePasskey(deployment.passkeyVerifier, "another.example");
  const exchange = { signers: [first, second], oldSigner: second, deployment };
  await fails(replaceSigner(connection, { ...exchange, newSigner: wrong }), DeviceRefused);
  await replaceSigner(connection, { ...exchange, newSigner: backup });
  assert.equal(await signersOf(), 2);
  await sendAccountCall(connection, pay(200), [first, backup]);
  await fails(sendAccountCall(connection, pay(200), [first, second]), CallRefused);
  second.sign = backup.sign;
  second.key = backup.key;
});

await step("an incident shows in the account and in the preview", async () => {
  await callRegistry("panic", { ...record, guard: team.publicKey() });
  const during = await readAccount(server, { policy: deployment.policy, account });
  assert.equal(during.locked, true);
  assert.deepEqual(during.open, settings.packages);
  const { devices, refusal } = await preview(1);
  assert.deepEqual([devices, refusal.name], [2, "Incident"]);
  await callRegistry("clear", record);
  const after = await readAccount(server, { policy: deployment.policy, account });
  assert.deepEqual([after.locked, after.open, after.incidents], [true, [], 1]);
  await sendAccountCall(connection, renewVault(account, deployment.policy, after.incidents), [first, second]);
  const unlocked = await readAccount(server, { policy: deployment.policy, account });
  assert.equal(unlocked.locked, false);
  assert.equal((await preview(1)).devices, 1);
});

await others;

async function callRegistry(method, args) {
  const client = new registryContract.Client({
    contractId: deployment.registry,
    ...TESTNET,
    server,
    publicKey: team.publicKey(),
  });
  const receipt = await sendCall(server, await client[method](args), team);
  assert.ok(receipt.succeeded, `${method} failed: ${explorer.transaction(receipt.hash)}`);
}

function approve(spender, amount, ledger) {
  return new Contract(XLM).call(
    "approve",
    address(account),
    address(spender),
    i128(amount),
    u32(ledger),
  );
}

function addRule(name, signers) {
  return new Contract(account).call(
    "add_context_rule",
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Default")]),
    nativeToScVal(name, { type: "string" }),
    xdr.ScVal.scvVoid(),
    xdr.ScVal.scvVec(signers.map(signerScVal)),
    xdr.ScVal.scvMap([]),
  );
}

/** Stops at the first step that fails: the next ones build on it. */
async function step(title, run) {
  const note = await run();
  console.log(`PASS  ${title}${note ? `: ${note}` : ""}`);
}
