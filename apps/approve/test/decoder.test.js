import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { test } from "node:test";
import {
  TESTNET,
  addPolicy,
  addSigner,
  authDigest,
  cancelPayment,
  queuePayment,
  removeRecipient,
  removeSigner,
  renewVault,
  saveRecipient,
  scvStruct,
  setLimit,
  setPackages,
  signerScVal,
  transfer,
} from "@fusebell/core";
import {
  Address,
  Contract,
  Networks,
  StrKey,
  hash,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk/base";
import { chooseLanguage } from "../build/language.js";
import { readRule, secondsLeft } from "../build/ledger.js";
import { TEST_XLM, formatAmount, readOrder } from "../build/order.js";
import { approvalDigest, decodeRequest } from "../build/xdr.js";

const contract = () => StrKey.encodeContract(randomBytes(32));
const account = () => StrKey.encodeEd25519PublicKey(randomBytes(32));
const muxed = () =>
  Address.fromString(
    StrKey.encodeMed25519PublicKey(Buffer.concat([randomBytes(32), randomBytes(8)])),
  ).toString();
const amount = () => BigInt(`0x${randomBytes(randomInt(1, 15)).toString("hex")}`) + 1n;

const POLICY = contract();
const DEVICE = { kind: "external", verifier: contract(), key: new Uint8Array(randomBytes(97)) };
const SETTINGS = {
  registry: contract(),
  packages: [
    { name: "@scope/some.package_1", owner: account() },
    { name: "Old-Name", owner: account() },
  ],
  token: TEST_XLM,
  recipients: [account(), muxed(), contract()],
  dailyLimit: 1_005_000_000n,
  queueDelay: 86_400,
};

/** The bytes the network asks a vault to sign, made by the official SDK. */
function preimageOf(operation, vault, change = {}) {
  const call = operation.body.invokeHostFunctionOp.hostFunction.invokeContract;
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations: change.subInvocations ?? [],
  });
  return xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
    new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
      networkId: hash(change.network ?? TESTNET.networkPassphrase),
      nonce: randomBytes(8).readBigInt64BE(),
      signatureExpirationLedger: change.expiration ?? randomInt(2 ** 32 - 1),
      address: Address.fromString(vault).toScAddress(),
      invocation,
    }),
  ).toXdr();
}

const read = (preimage, rule = 0) => readOrder(decodeRequest(preimage), POLICY, rule);

test("the page reads and signs exactly what the official SDK wrote, 8,000 random orders", async () => {
  for (let i = 0; i < 1_000; i++) {
    const vault = contract();
    const to = [account, muxed, contract][i % 3]();
    const units = amount();
    const expiration = randomInt(2 ** 32 - 1);
    const rule = i % 4;
    const orders = [
      [transfer(TEST_XLM, { from: vault, to, amount: units }), { kind: "pay", to }],
      [queuePayment(vault, POLICY, { to, amount: units }, rule), { kind: "queue", to }],
      [cancelPayment(vault, POLICY, { to, amount: units }, rule), { kind: "cancel", to }],
      [saveRecipient(vault, POLICY, to, rule), { kind: "save", to }],
      [renewVault(vault, POLICY, i, rule), { kind: "unlock", incidents: i }],
      [removeRecipient(vault, POLICY, to, rule), { kind: "forget", to }],
      [setLimit(vault, POLICY, units, rule), { kind: "limit" }],
      [removeSigner(vault, i, rule), { kind: "remove", signerId: i }],
    ];
    for (const [operation, expected] of orders) {
      const preimage = preimageOf(operation, vault, { expiration });
      const { order, ...rest } = read(preimage, rule);
      const { amount: shown, ...seen } = order;
      assert.deepEqual(seen, expected);
      assert.deepEqual(rest, { vault, expirationLedger: expiration });
      if (shown) {
        const [whole, fraction = ""] = shown.replaceAll("\u202f", "").split(".");
        assert.equal(BigInt(whole + fraction.padEnd(7, "0")), units);
      }
      assert.deepEqual(
        await approvalDigest(preimage, vault, rule),
        Uint8Array.from(authDigest(vault, hash(preimage), rule)),
      );
    }
  }
});

test("devices, packages and settings are shown completely", () => {
  const vault = contract();
  const order = (operation, rule) => read(preimageOf(operation, vault), rule).order;
  const { verifier, key } = DEVICE;
  assert.deepEqual(order(addSigner(vault, DEVICE, 2), 2), { kind: "add", device: { kind: "key", verifier, key } });
  const address = account();
  assert.deepEqual(order(addSigner(vault, { kind: "delegated", address })), {
    kind: "add",
    device: { kind: "account", address },
  });
  const { registry, packages, recipients } = SETTINGS;
  assert.deepEqual(order(setPackages(vault, POLICY, SETTINGS)), { kind: "packages", registry, packages });
  assert.deepEqual(order(addPolicy(vault, POLICY, SETTINGS)), {
    kind: "subscribe",
    registry,
    packages,
    recipients,
    limit: "100.50",
    delay: 86_400n,
  });
  const many = { ...SETTINGS, recipients: Array.from({ length: 50 }, muxed), dailyLimit: 0n };
  assert.deepEqual(order(addPolicy(vault, POLICY, many)).recipients, many.recipients);
  assert.equal(order(addPolicy(vault, POLICY, many)).limit, "0.00");
});

test("an amount looks the same in every language", () => {
  const amounts = [
    [30_000_000_000n, "3\u202f000.00"],
    [30_005_000_000n, "3\u202f000.50"],
    [12_345_678_901_234_567n, "1\u202f234\u202f567\u202f890.1234567"],
    [1n, "0.0000001"],
    [100_000n, "0.01"],
  ];
  for (const [units, shown] of amounts) assert.equal(formatAmount(units), shown);
});

test("the visitor's choice and browser decide the language", () => {
  assert.equal(chooseLanguage(null, ["de-DE", "es-MX", "tr"]), "es");
  assert.equal(chooseLanguage("tr", ["en-US"]), "tr");
  assert.equal(chooseLanguage("constructor", ["fr"]), "en");
  assert.equal(chooseLanguage(null, []), "en");
});

test("a request counts for an hour at most", () => {
  assert.equal(secondsLeft(160, 100), 300);
  assert.equal(secondsLeft(820, 100), 3_600);
  assert.throws(() => secondsLeft(821, 100), /more than an hour/);
  assert.throws(() => secondsLeft(100, 100), /is over/);
  assert.throws(() => secondsLeft(99, 100), /is over/);
});

/** Answers like the RPC from entries that the official SDK wrote. */
function serveLedger(t, vault, entries, answer = (result) => Response.json({ jsonrpc: "2.0", id: 1, result })) {
  const place = (name, id) => ({
    contract: Address.fromString(vault).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), nativeToScVal(id, { type: "u32" })]),
    durability: xdr.ContractDataDurability.persistent,
  });
  const stored = entries.map(([name, id, val]) => ({
    key: xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(place(name, id))).toXdr("base64"),
    xdr: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({ ext: xdr.ExtensionPoint.v0(), ...place(name, id), val }),
    ).toXdr("base64"),
  }));
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, TESTNET.rpcUrl);
    const { method, params } = JSON.parse(body);
    assert.equal(method, "getLedgerEntries");
    return answer({ latestLedger: 500, entries: stored.filter(({ key }) => params.keys.includes(key)) });
  });
}

const u32 = (value) => nativeToScVal(value, { type: "u32" });
const ruleWith = (ids, validUntil = xdr.ScVal.scvVoid()) =>
  scvStruct({
    context_type: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Default")]),
    name: nativeToScVal("café", { type: "string" }),
    policy_ids: xdr.ScVal.scvVec([u32(0)]),
    signer_ids: xdr.ScVal.scvVec(ids.map(u32)),
    valid_until: validUntil,
  });
const signerEntry = (signer) => scvStruct({ signer: signerScVal(signer), count: u32(1) });

test("the page reads the devices of a rule by their keys", async (t) => {
  const vault = contract();
  const address = account();
  serveLedger(t, vault, [
    ["ContextRuleData", 3, ruleWith([0, 7], u32(900))],
    ["SignerData", 0, signerEntry({ kind: "delegated", address })],
    ["SignerData", 7, signerEntry(DEVICE)],
  ]);
  const { latestLedger, devices } = await readRule(vault, 3);
  assert.equal(latestLedger, 500);
  assert.deepEqual([...devices], [
    [0, { kind: "account", address }],
    [7, { kind: "key", verifier: DEVICE.verifier, key: DEVICE.key }],
  ]);
  await assert.rejects(readRule(vault, 4), /does not know this rule/);
});

test("without a full answer of the ledger there is no rule", async (t) => {
  const vault = contract();
  const entries = [["ContextRuleData", 0, ruleWith([0])]];
  serveLedger(t, vault, entries);
  // The device itself is missing.
  await assert.rejects(readRule(vault, 0), /does not know/);
  for (const [answer, reason] of [
    [() => new Response("busy", { status: 503 }), /does not answer/],
    [() => Promise.reject(new TypeError("offline")), /does not answer/],
    [() => Response.json({ jsonrpc: "2.0", id: 1, error: { message: "no" } }), /does not answer/],
    [() => Response.json({ result: { entries: null, latestLedger: 5 } }), /unexpected answer/],
    [({ entries }) => Response.json({ result: { entries, latestLedger: "500" } }), /unexpected answer/],
  ]) {
    t.mock.restoreAll();
    serveLedger(t, vault, entries, answer);
    await assert.rejects(readRule(vault, 0), reason);
  }
  // Another contract's entry under the right key is no answer either.
  t.mock.restoreAll();
  const other = contract();
  serveLedger(t, vault, entries, ({ entries: [entry] }) => {
    const data = Buffer.from(entry.xdr, "base64");
    data.set(StrKey.decodeContract(other), 12);
    return Response.json({ result: { latestLedger: 5, entries: [{ ...entry, xdr: data.toString("base64") }] } });
  });
  await assert.rejects(readRule(vault, 0), /unexpected answer/);
});

test("requests the page does not fully understand are refused", () => {
  const vault = contract();
  const to = account();
  const pay = (token, args = {}) => transfer(token, { from: vault, to, amount: 5n, ...args });
  const execute = (target, method, args) =>
    new Contract(vault).call(
      "execute",
      Address.fromString(target).toScVal(),
      xdr.ScVal.scvSymbol(method),
      xdr.ScVal.scvVec(args),
    );
  const own = [Address.fromString(vault).toScVal(), nativeToScVal(0, { type: "u32" })];
  const otherVault = Address.fromString(contract()).toScVal();
  const payment = [Address.fromString(to).toScVal(), nativeToScVal(5n, { type: "i128" })];
  const otherRule = nativeToScVal(1, { type: "u32" });
  const nothing = nativeToScVal(0n, { type: "i128" });
  const hidden = invocationOf(pay(TEST_XLM));
  const cases = [
    [/unknown contract/, preimageOf(renewVault(vault, contract(), 0), vault)],
    [/does not know/, preimageOf(pay(contract()), vault)],
    [/does not know/, preimageOf(new Contract(TEST_XLM).call("approve"), vault)],
    [/expected form/, preimageOf(execute(POLICY, "set_limit", own), vault)],
    [/does not know/, preimageOf(execute(POLICY, "uninstall", own), vault)],
    [/not positive/, preimageOf(setLimit(vault, POLICY, -1n), vault)],
    [/another rule/, preimageOf(removeSigner(vault, 0, 1), vault)],
    [/another rule/, preimageOf(addSigner(vault, DEVICE, 1), vault)],
    [/unknown contract/, preimageOf(addPolicy(vault, contract(), SETTINGS), vault)],
    [/no token but/, preimageOf(addPolicy(vault, POLICY, { ...SETTINGS, token: contract() }), vault)],
    [/forbidden characters/, preimageOf(setPackages(vault, POLICY, { ...SETTINGS, packages: [{ name: "a\u202eb", owner: to }] }), vault)],
    [/forbidden characters/, preimageOf(setPackages(vault, POLICY, { ...SETTINGS, packages: [{ name: "", owner: to }] }), vault)],
    [/does not come from this vault/, preimageOf(pay(TEST_XLM, { from: contract() }), vault)],
    [/not positive/, preimageOf(pay(TEST_XLM, { amount: 0n }), vault)],
    [/not positive/, preimageOf(pay(TEST_XLM, { amount: -5n }), vault)],
    [/another account/, preimageOf(execute(POLICY, "renew", [otherVault, own[1]]), vault)],
    [/expected form/, preimageOf(execute(POLICY, "renew", own), vault)],
    [/unknown contract/, preimageOf(cancelPayment(vault, contract(), { to, amount: 5n }), vault)],
    [/another account/, preimageOf(execute(POLICY, "cancel", [otherVault, own[1], ...payment]), vault)],
    [/another rule/, preimageOf(execute(POLICY, "cancel", [own[0], otherRule, ...payment]), vault)],
    [/expected form/, preimageOf(execute(POLICY, "cancel", own), vault)],
    [/expected form/, preimageOf(execute(POLICY, "cancel", [...own, payment[0]]), vault)],
    [/expected form/, preimageOf(execute(POLICY, "cancel", [...own, ...payment.toReversed()]), vault)],
    [/expected form/, preimageOf(execute(POLICY, "cancel", [...own, ...payment, own[1]]), vault)],
    [/not positive/, preimageOf(execute(POLICY, "cancel", [...own, payment[0], nothing]), vault)],
    [/not for Stellar testnet/, preimageOf(pay(TEST_XLM), vault, { network: Networks.PUBLIC })],
    [/not for a vault/, preimageOf(pay(TEST_XLM), to)],
    [/hides further calls/, preimageOf(pay(TEST_XLM), vault, { subInvocations: [hidden] })],
    [/cannot show/, preimageOf(execute(POLICY, "renew", [xdr.ScVal.scvBool(true)]), vault)],
  ];
  for (const [reason, preimage] of cases) {
    assert.throws(() => read(preimage), reason);
  }
  const good = preimageOf(pay(TEST_XLM), vault);
  assert.throws(() => read(good.slice(0, -4)), /too early/);
  assert.throws(() => read(new Uint8Array([...good, 0, 0, 0, 0])), /extra data/);
  assert.throws(() => read(new Uint8Array()), /too early/);
});

test("no altered byte goes unnoticed", async () => {
  const vault = contract();
  const good = preimageOf(transfer(TEST_XLM, { from: vault, to: muxed(), amount: 7n }), vault);
  const digest = Buffer.from(await approvalDigest(good, vault, 0)).toString("hex");
  for (let at = 0; at < good.length; at++) {
    const bad = Uint8Array.from(good);
    bad[at] ^= 1;
    const signed = Buffer.from(await approvalDigest(bad, vault, 0)).toString("hex");
    assert.notEqual(signed, digest);
  }
});

function invocationOf(operation) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      operation.body.invokeHostFunctionOp.hostFunction.invokeContract,
    ),
    subInvocations: [],
  });
}
