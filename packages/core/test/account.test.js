import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CallRefused,
  DEVICE_TEST,
  DeviceRefused,
  MAIN_RULE,
  OpenRules,
  addPolicy,
  addSigner,
  authDigest,
  buildVaultAuth,
  cancelPayment,
  countCalls,
  explainRefusal,
  previewPayment,
  queuePayment,
  readAccount,
  readAllowances,
  removeRecipient,
  removeSigner,
  renewVault,
  replaceSigner,
  saveRecipient,
  scvStruct,
  setLimit,
  setPackages,
  subscribe,
} from "@fusebell/core";
import {
  Account,
  Address,
  Keypair,
  Networks,
  SorobanDataBuilder,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk/base";
import {
  ACCOUNT,
  DEFAULT,
  LAPTOP,
  LATEST,
  MAIN,
  PHONE,
  POLICY,
  SETTINGS,
  THIEF,
  TOKEN,
  accountWith,
  address,
  contract,
  policyState,
  recordOf,
  rpc,
  variant,
} from "./smart-account.js";

const VERIFIER = PHONE.verifier;
const deployment = {
  registry: SETTINGS.registry,
  policy: POLICY,
  token: TOKEN,
  passkeyVerifier: VERIFIER,
};
const SOURCE = Keypair.random().publicKey();
const symbol = (name) => xdr.ScVal.scvSymbol(name);

/** What the network reports when `contract` refuses with `code`. */
function refusedBy(contractId, code) {
  const event = new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: Address.fromString(contractId).toScAddress().contractId,
    type: xdr.ContractEventType.diagnostic,
    body: xdr.ContractEventBody.v0(
      new xdr.ContractEventV0({
        topics: [symbol("error"), xdr.ScVal.scvError(xdr.ScError.sceContract(code))],
        data: xdr.ScVal.scvVoid(),
      }),
    ),
  });
  const error = `HostError: Error(Contract, #${code})`;
  return { error, events: [new xdr.DiagnosticEvent({ inSuccessfulContractCall: false, event })] };
}

/** The contract call in a transaction. */
function callOf(transaction) {
  const { hostFunction } = transaction.toEnvelope().v1.tx.operations[0].body.invokeHostFunctionOp;
  const { contractAddress, functionName, args } = hostFunction.invokeContract;
  const to = Address.fromScAddress(contractAddress).toString();
  return { to, method: String(functionName), args, invoked: hostFunction.invokeContract };
}

/** A connection to `ledger`. `simulate` answers each call. Nothing may be sent unless it says so. */
async function connect(t, ledger, simulate) {
  const server = await rpc(t, ledger);
  const asked = [];
  server.getAccount = async (id) => new Account(id, "1");
  server.simulateTransaction = async (transaction) => {
    const call = callOf(transaction);
    asked.push(call.method);
    return simulate(call);
  };
  const send = () => assert.fail("nothing may be sent");
  const connection = { server, networkPassphrase: Networks.TESTNET, account: ACCOUNT, source: SOURCE, send };
  return { connection, asked };
}

const alone = { entries: accountWith([{ ...MAIN, signers: [0] }]) };
const signing = (id, sign = () => new Uint8Array(64)) => ({ ...id, sign });
const subscription = {
  deployment,
  settings: SETTINGS,
  signers: [signing(PHONE)],
  review: () => assert.fail("nothing to review"),
};

test("a passkey of another site is refused before the account learns of it", async (t) => {
  const seen = [];
  const newSigner = signing(LAPTOP, (digest, text) => {
    seen.push({ digest, text: new TextDecoder().decode(text) });
    return new Uint8Array(1);
  });
  const { connection, asked } = await connect(t, alone, () => refusedBy(VERIFIER, 1));
  await assert.rejects(subscribe(connection, { ...subscription, newSigner }), (error) => {
    assert.ok(error instanceof DeviceRefused);
    assert.equal(error.refusal.name, "WrongRelyingParty");
    assert.match(error.message, /was not added. This passkey belongs to another site/);
    return true;
  });
  assert.deepEqual(asked, ["verify"]);
  // The device signed a text that says what it is, and that is new each time.
  await assert.rejects(subscribe(connection, { ...subscription, newSigner }), DeviceRefused);
  for (const { digest, text } of seen) {
    assert.ok(text.startsWith(DEVICE_TEST));
    assert.deepEqual([...digest], [...hash(text)]);
  }
  assert.notEqual(seen[0].text, seen[1].text);
});

test("a device whose signature does not count is refused, and one that signs nothing too", async (t) => {
  const no = { result: { retval: xdr.ScVal.scvBool(false) } };
  const { connection, asked } = await connect(t, alone, () => no);
  const newSigner = signing(LAPTOP);
  await assert.rejects(subscribe(connection, { ...subscription, newSigner }), DeviceRefused);
  const silent = signing(LAPTOP, () => Promise.reject(new Error("The window was closed")));
  await assert.rejects(subscribe(connection, { ...subscription, newSigner: silent }), /window was closed/);
  assert.deepEqual(asked, ["verify"]);
});

test("replacing a device tests the new one first and keeps the old one if it fails", async (t) => {
  const { connection, asked } = await connect(t, { entries: accountWith([MAIN]) }, () => refusedBy(VERIFIER, 1));
  const signers = [signing(PHONE), signing(LAPTOP)];
  const exchange = { deployment, signers, newSigner: signing(THIEF) };
  await assert.rejects(replaceSigner(connection, { ...exchange, oldSigner: LAPTOP }), DeviceRefused);
  assert.deepEqual(asked, ["verify"]);
  await assert.rejects(replaceSigner(connection, { ...exchange, oldSigner: THIEF }), /does not know the device/);
});

test("a rule that one device adds while the policy is on its way stops the subscription", async (t) => {
  const subscribed = { ...MAIN, policies: [POLICY], settings: SETTINGS };
  const late = { id: 1, name: "late", type: DEFAULT, signers: [0] };
  /** Both devices are on the account already. `after` are its rules once it has the policy. */
  const run = async (after) => {
    const ledger = { entries: accountWith([MAIN]) };
    const { connection, asked } = await connect(t, ledger, ({ invoked }) => ({
      _parsed: true,
      latestLedger: LATEST,
      minResourceFee: "1",
      transactionData: new SorobanDataBuilder(),
      result: { auth: [unsigned(invocationOf(invoked))], retval: xdr.ScVal.scvVoid() },
    }));
    connection.server.getHealth = async () => ({ oldestLedger: 90 });
    connection.server.getEvents = async () => ({
      events: [],
      latestLedger: LATEST,
      cursor: `${BigInt(LATEST) << 32n}-0`,
    });
    connection.send = async () => {
      ledger.entries = accountWith(after);
      return { succeeded: true };
    };
    const result = subscribe(connection, { ...subscription, newSigner: signing(LAPTOP) });
    return { result, asked };
  };
  const calm = await run([subscribed]);
  assert.deepEqual((await calm.result).allowances, []);
  assert.deepEqual(calm.asked, ["add_policy", "add_policy"], "simulated without and with signatures");
  await assert.rejects((await run([subscribed, late])).result, (error) => {
    assert.ok(error instanceof OpenRules);
    assert.deepEqual(error.rules, [{ id: 1, name: "late", certain: true }]);
    return true;
  });
});

/** What a wallet shows for the subscribed account, with this state of the policy and its packages. */
async function show(t, state, record) {
  const entries = [
    ...accountWith([{ ...MAIN, policies: [POLICY], settings: SETTINGS }]),
    ...policyState(state),
    ...SETTINGS.packages.flatMap((ref, i) => recordOf(ref, i === 0 ? record : {})),
  ];
  return readAccount(await rpc(t, { entries }), { policy: POLICY, account: ACCOUNT });
}

test("a payment stops counting against the limit when the policy forgets its hour", async (t) => {
  const hour = 500_000;
  t.mock.timers.enable({ apis: ["Date"], now: hour * 3_600_000 });
  const left = async (...spending) => (await show(t, { spending })).limitLeft;
  assert.equal(await left([hour - 24, 30n], [hour, 20n]), 50n, "the policy still counts this hour");
  assert.equal(await left([hour - 25, 30n], [hour, 20n]), 80n, "and no longer this one");
});

test("an account created during an incident stays locked when the incident ends", async (t) => {
  const known = { incidents: 1, duringIncident: true };
  const during = await show(t, known, { count: 1, open: true });
  assert.deepEqual([during.locked, during.open], [true, [SETTINGS.packages[0]]]);
  const after = await show(t, known, { count: 1 });
  assert.deepEqual([after.locked, after.open, after.incidents], [true, [], 1]);
  assert.equal((await show(t, { incidents: 1 }, { count: 1 })).locked, false, "until its owner renews");
});

test("a preview asks the policy with one device, then with two", async (t) => {
  const main = { ...MAIN, policies: [POLICY], settings: SETTINGS };
  const fine = { result: { retval: xdr.ScVal.scvVoid() } };
  const payment = { to: contract(), amount: 5n };
  const counts = [];
  /** `needed` devices satisfy the policy. */
  const preview = async (needed, transfer = fine) => {
    const { connection } = await connect(t, { entries: accountWith([main]) }, ({ to, method, args }) => {
      if (method === "transfer") return transfer;
      assert.deepEqual([to, method], [POLICY, "enforce"]);
      const devices = args[1].vec.length;
      counts.push(devices);
      assert.deepEqual(scValToNative(args[0])[1].args, [ACCOUNT, payment.to, payment.amount]);
      return devices >= needed ? fine : refusedBy(POLICY, 8);
    });
    return previewPayment(connection, payment, deployment);
  };
  assert.deepEqual(await preview(1), { devices: 1, refusal: null });
  const two = await preview(2);
  assert.equal(two.devices, 2);
  assert.equal(two.refusal.contract, "policy");
  assert.equal((await preview(3)).devices, null);
  assert.deepEqual(counts, [1, 1, 2, 1, 2]);
  const poor = await preview(1, refusedBy(TOKEN, 10));
  assert.deepEqual([poor.devices, poor.refusal.name], [null, "BalanceTooLow"]);
  // An answer about something else is no answer about the payment.
  await assert.rejects(preview(1, { error: "the server is busy", events: [] }), /busy/);
  const { connection } = await connect(t, alone, () => fine);
  await assert.rejects(previewPayment(connection, payment, deployment), /does not carry this policy/);
});

test("the same number means something else in each contract", () => {
  const nameOf = (contract, code) => explainRefusal(new CallRefused([code], "", contract), deployment);
  assert.equal(nameOf(POLICY, 1).name, "AlreadyInstalled");
  assert.equal(nameOf(VERIFIER, 1).name, "WrongRelyingParty");
  const inRegistry = nameOf(SETTINGS.registry, 1);
  assert.equal(inRegistry.contract, "registry");
  assert.notEqual(inRegistry.name, "AlreadyInstalled");
  assert.deepEqual(
    [nameOf(ACCOUNT, 3014).contract, nameOf(ACCOUNT, 3014).name],
    ["account", "ContextRuleIdsLengthMismatch"],
  );
  // A contract we do not know keeps its number and gets no name of ours.
  const stranger = contract();
  assert.deepEqual(
    [nameOf(stranger, 1).contract, nameOf(stranger, 1).name, nameOf(stranger, 1).address],
    ["unknown", "Error 1", stranger],
  );
  // The receipt of a failed transaction says the same.
  assert.deepEqual(explainRefusal({ errors: [1], refusedBy: VERIFIER }, deployment), nameOf(VERIFIER, 1));
  assert.equal(explainRefusal(new CallRefused([], "Error(Auth, InvalidAction)"), deployment).code, null);
});

const invocationOf = (call, subInvocations = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  });
const invocation = (...subInvocations) =>
  invocationOf(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(TOKEN).toScAddress(),
      functionName: "swap",
      args: [],
    }),
    subInvocations,
  );

/** What the network asks the account to sign before it runs `rootInvocation`. */
const unsigned = (rootInvocation) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(ACCOUNT).toScAddress(),
        nonce: 7n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation,
  });

test("the signature names the rule once for every call inside", async () => {
  const swap = invocation(invocation(), invocation(invocation()));
  assert.equal(countCalls(swap), 4);
  const entry = unsigned(swap);
  const digests = [];
  const phone = signing(PHONE, (digest, request) => {
    digests.push([digest, hash(request)]);
    return new Uint8Array(64);
  });
  const options = { vault: ACCOUNT, signers: [phone], validUntilLedger: 9, networkPassphrase: Networks.TESTNET };
  const [signed] = await buildVaultAuth(entry, { ...options, rule: 3 });
  const signature = scValToNative(signed.credentials.address.signature);
  assert.deepEqual(signature.context_rule_ids, [3, 3, 3, 3]);
  const [[digest, payload]] = digests;
  assert.deepEqual([...digest], [...authDigest(ACCOUNT, payload, 3, 4)]);
});

test("every order may name another rule than the first", () => {
  const to = SOURCE;
  const orders = [
    (...rule) => queuePayment(ACCOUNT, POLICY, { to, amount: 1n }, ...rule),
    (...rule) => cancelPayment(ACCOUNT, POLICY, { to, amount: 1n }, ...rule),
    (...rule) => renewVault(ACCOUNT, POLICY, 1, ...rule),
    (...rule) => setPackages(ACCOUNT, POLICY, SETTINGS, ...rule),
    (...rule) => saveRecipient(ACCOUNT, POLICY, to, ...rule),
    (...rule) => removeRecipient(ACCOUNT, POLICY, to, ...rule),
    (...rule) => setLimit(ACCOUNT, POLICY, 5n, ...rule),
  ];
  const argsOf = (operation) => operation.body.invokeHostFunctionOp.hostFunction.invokeContract.args;
  for (const order of orders) {
    assert.equal(scValToNative(argsOf(order())[2])[1], MAIN_RULE);
    assert.equal(scValToNative(argsOf(order(4))[2])[1], 4);
  }
  for (const change of [
    (...rule) => addSigner(ACCOUNT, PHONE, ...rule),
    (...rule) => removeSigner(ACCOUNT, 1, ...rule),
    (...rule) => addPolicy(ACCOUNT, POLICY, SETTINGS, ...rule),
  ]) {
    assert.equal(scValToNative(argsOf(change())[0]), MAIN_RULE);
    assert.equal(scValToNative(argsOf(change(4))[0]), 4);
  }
});

test("allowances that still count are listed, whoever the events or the owner name", async () => {
  const [spent, live, expired, named] = Array.from({ length: 4 }, contract);
  const allowed = {
    [spent]: { amount: 0n, until: 900 },
    [live]: { amount: 5n, until: 500 },
    [expired]: { amount: 5n, until: 499 },
    [named]: { amount: 7n, until: 900 },
  };
  const i128 = (value) => nativeToScVal(value, { type: "i128" });
  const u32 = (value) => nativeToScVal(value, { type: "u32" });
  const entries = Object.entries(allowed).map(([spender, { amount, until }]) => ({
    key: variant("Allowance", scvStruct({ from: address(ACCOUNT), spender: address(spender) })),
    val: scvStruct({ amount: i128(amount), live_until_ledger: u32(until) }),
  }));
  let filter;
  const server = {
    getHealth: async () => ({ oldestLedger: 90 }),
    getEvents: async ({ startLedger, filters }) => {
      assert.equal(startLedger, 100);
      filter = filters;
      const events = [spent, live, expired, live].map((spender) => ({
        topic: [symbol("approve"), address(ACCOUNT), address(spender), nativeToScVal("native")],
      }));
      return { events, latestLedger: 500, cursor: `${500n << 32n}-0` };
    },
    getLedgerEntries: async (...keys) => {
      const [{ type, contractData }] = keys;
      assert.equal(type, "contractData");
      if (contractData.key.type === "scvLedgerKeyContractInstance") {
        const instance = new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
          storage: null,
        });
        return { latestLedger: 500, entries: [{ val: dataOf(contractData, xdr.ScVal.scvContractInstance(instance)) }] };
      }
      assert.equal(contractData.durability, xdr.ContractDataDurability.temporary);
      const wanted = keys.map((key) => key.contractData.key.toXdr("base64"));
      const found = entries.filter(({ key }) => wanted.includes(key.toXdr("base64")));
      return { latestLedger: 500, entries: found.map(({ key, val }) => ({ val: dataOf({ ...contractData, key }, val) })) };
    },
  };
  const { found, since } = await readAllowances(server, TOKEN, ACCOUNT, [named]);
  assert.equal(since, 100);
  assert.deepEqual(found, [
    { spender: named, amount: 7n, until: 900 },
    { spender: live, amount: 5n, until: 500 },
  ]);
  // One pattern for both kinds of token. The RPC gives up on two for one as busy as XLM.
  assert.equal(filter[0].topics.length, 1);
  assert.equal(filter[0].topics[0].at(-1), "**");
});

function dataOf({ key }, val) {
  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: Address.fromString(TOKEN).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.temporary,
      val,
    }),
  );
}
