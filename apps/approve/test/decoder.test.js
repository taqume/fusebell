import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { test } from "node:test";
import {
  TESTNET,
  authDigest,
  cancelPayment,
  queuePayment,
  renewVault,
  saveRecipient,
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
import { TEST_XLM, readOrder } from "../build/order.js";
import { approvalDigest, decodeRequest } from "../build/xdr.js";

const contract = () => StrKey.encodeContract(randomBytes(32));
const account = () => StrKey.encodeEd25519PublicKey(randomBytes(32));
const muxed = () =>
  Address.fromString(
    StrKey.encodeMed25519PublicKey(Buffer.concat([randomBytes(32), randomBytes(8)])),
  ).toString();
const amount = () => BigInt(`0x${randomBytes(randomInt(1, 15)).toString("hex")}`) + 1n;

const POLICY = contract();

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

const read = (preimage, policy = POLICY) => readOrder(decodeRequest(preimage), policy);

test("the page reads and signs exactly what the official SDK wrote, 5,000 random orders", async () => {
  for (let i = 0; i < 1_000; i++) {
    const vault = contract();
    const to = [account, muxed, contract][i % 3]();
    const units = amount();
    const expiration = randomInt(2 ** 32 - 1);
    const orders = [
      [transfer(TEST_XLM, { from: vault, to, amount: units }), { kind: "pay", to }],
      [queuePayment(vault, POLICY, { to, amount: units }), { kind: "queue", to }],
      [cancelPayment(vault, POLICY, { to, amount: units }), { kind: "cancel", to }],
      [saveRecipient(vault, POLICY, to), { kind: "save", to }],
      [renewVault(vault, POLICY, i), { kind: "unlock", incidents: i }],
    ];
    for (const [operation, expected] of orders) {
      const preimage = preimageOf(operation, vault, { expiration });
      const { order, ...rest } = read(preimage);
      const { amount: shown, ...seen } = order;
      assert.deepEqual(seen, expected);
      assert.deepEqual(rest, { vault, expirationLedger: expiration });
      if (shown) {
        const [whole, fraction = ""] = shown.replaceAll(",", "").split(".");
        assert.equal(BigInt(whole + fraction.padEnd(7, "0")), units);
      }
      assert.deepEqual(
        await approvalDigest(preimage, vault),
        Uint8Array.from(authDigest(vault, hash(preimage))),
      );
    }
  }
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
    [/does not know/, preimageOf(execute(POLICY, "set_limit", own), vault)],
    [/does not come from this vault/, preimageOf(pay(TEST_XLM, { from: contract() }), vault)],
    [/not positive/, preimageOf(pay(TEST_XLM, { amount: 0n }), vault)],
    [/not positive/, preimageOf(pay(TEST_XLM, { amount: -5n }), vault)],
    [/another account/, preimageOf(execute(POLICY, "renew", [otherVault, own[1]]), vault)],
    [/expected form/, preimageOf(execute(POLICY, "renew", own), vault)],
    [/unknown contract/, preimageOf(cancelPayment(vault, contract(), { to, amount: 5n }), vault)],
    [/another account/, preimageOf(execute(POLICY, "cancel", [otherVault, own[1], ...payment]), vault)],
    [/another account/, preimageOf(execute(POLICY, "cancel", [own[0], otherRule, ...payment]), vault)],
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
  const digest = Buffer.from(await approvalDigest(good, vault)).toString("hex");
  for (let at = 0; at < good.length; at++) {
    const bad = Uint8Array.from(good);
    bad[at] ^= 1;
    const signed = Buffer.from(await approvalDigest(bad, vault)).toString("hex");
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
