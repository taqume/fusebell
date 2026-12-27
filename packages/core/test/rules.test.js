import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { test } from "node:test";
import {
  OpenRules,
  checkOtherRules,
  closeOpenRules,
  createServer,
  removeRule,
  scvStruct,
} from "@fusebell/core";
import { Address, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";

const contract = () => StrKey.encodeContract(randomBytes(32));
const address = (value) => Address.fromString(value).toScVal();
const u32 = (value) => nativeToScVal(value, { type: "u32" });
const text = (value) => nativeToScVal(value, { type: "string" });
const list = (values, convert) => xdr.ScVal.scvVec(values.map(convert));
const variant = (name, ...values) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...values]);

const ACCOUNT = contract();
const POLICY = contract();
const TOKEN = contract();
const OTHER_POLICY = contract();
const LATEST = 500;
/** The account numbers its policies. These are the two it knows. */
const POLICIES = [POLICY, OTHER_POLICY];

const DEFAULT = variant("Default");
const callTo = (target) => variant("CallContract", address(target));
const MAIN = { id: 0, name: "main", type: DEFAULT, signers: [0, 1] };

function stored(key, val) {
  const parts = {
    contract: Address.fromString(ACCOUNT).toScAddress(),
    key,
    durability: xdr.ContractDataDurability.persistent,
  };
  return {
    key: xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(parts)).toXdr("base64"),
    xdr: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({ ...parts, ext: xdr.ExtensionPoint.v0(), val }),
    ).toXdr("base64"),
    lastModifiedLedgerSeq: 1,
  };
}

/** What an OpenZeppelin smart account with these rules keeps on the ledger. */
function accountWith(rules, { count = rules.length, hidden = [] } = {}) {
  const nextId = Math.max(...rules.map(({ id }) => id)) + 1;
  const entry = (key, val) => new xdr.ScMapEntry({ key: variant(key), val: u32(val) });
  const instance = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm(new Uint8Array(32)),
      storage: [entry("Count", count), entry("NextId", nextId)],
    }),
  );
  return [
    stored(xdr.ScVal.scvLedgerKeyContractInstance(), instance),
    ...rules
      .filter(({ id }) => !hidden.includes(id))
      .map(({ id, name, type, signers, policies = [], validUntil }) =>
        stored(
          variant("ContextRuleData", u32(id)),
          scvStruct({
            name: text(name),
            context_type: type,
            valid_until: validUntil === undefined ? xdr.ScVal.scvVoid() : u32(validUntil),
            signer_ids: list(signers, u32),
            policy_ids: list(policies.map((policy) => POLICIES.indexOf(policy)), u32),
          }),
        ),
      ),
    ...POLICIES.map((policy, id) =>
      stored(variant("PolicyData", u32(id)), scvStruct({ policy: address(policy), count: u32(1) })),
    ),
  ];
}

/** An RPC that answers from `ledger.entries`, which a test may replace on its way. */
async function rpc(t, ledger) {
  const http = createHttpServer(async (request, response) => {
    const { id, params } = JSON.parse(await new Response(request).text());
    const found = ledger.entries.filter(({ key }) => params.keys.includes(key));
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({ jsonrpc: "2.0", id, result: { entries: found, latestLedger: LATEST } }),
    );
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const rpcUrl = `http://127.0.0.1:${http.address().port}`;
  return createServer({ rpcUrl }, { allowHttp: true });
}

const WATCHED = { policy: POLICY, token: TOKEN };
const check = async (t, entries) => checkOtherRules(await rpc(t, { entries }), ACCOUNT, WATCHED);

/** The rules that stop the subscription of an account with `MAIN` and `others`. */
async function stoppedBy(t, ...others) {
  try {
    await check(t, accountWith([MAIN, ...others]));
    return [];
  } catch (error) {
    if (!(error instanceof OpenRules)) throw error;
    return error.rules;
  }
}

test("an account with one rule can subscribe", async (t) => {
  assert.deepEqual(await stoppedBy(t), []);
});

test("another rule that pays with one key stops the subscription and is named", async (t) => {
  const spare = { id: 3, name: "old phone", type: DEFAULT, signers: [0] };
  await assert.rejects(check(t, accountWith([MAIN, spare])), (error) => {
    assert.ok(error instanceof OpenRules);
    assert.deepEqual(error.rules, [{ id: 3, name: "old phone", certain: true }]);
    assert.match(error.message, /rule 3 "old phone" allows it with one key/);
    return true;
  });
});

test("a rule for the token, the account or the policy counts like one for everything", async (t) => {
  const rules = [TOKEN, ACCOUNT, POLICY].map((target, i) => {
    return { id: i + 1, name: `rule ${i + 1}`, type: callTo(target), signers: [0] };
  });
  const found = await stoppedBy(t, ...rules);
  assert.deepEqual(found, rules.map(({ id, name }) => ({ id, name, certain: true })));
});

test("a rule that nobody can judge from outside stops it too, and says so", async (t) => {
  const limited = { id: 1, name: "limit", type: DEFAULT, signers: [0, 1], policies: [OTHER_POLICY] };
  const game = { id: 2, name: "game", type: callTo(contract()), signers: [0] };
  const future = { id: 4, name: "new kind", type: variant("Something"), signers: [0] };
  await assert.rejects(check(t, accountWith([MAIN, limited, game, future])), (error) => {
    assert.deepEqual(error.rules.map(({ id, certain }) => [id, certain]), [
      [1, false],
      [2, false],
      [4, false],
    ]);
    assert.match(error.message, /rule 1 "limit" may allow it/);
    return true;
  });
});

test("rules that cannot pay with one key do not stop it", async (t) => {
  const harmless = [
    { id: 1, name: "both keys", type: DEFAULT, signers: [0, 1] },
    { id: 2, name: "subscribed", type: DEFAULT, signers: [0, 1], policies: [POLICY] },
    { id: 3, name: "with a limit", type: DEFAULT, signers: [0, 1], policies: [OTHER_POLICY, POLICY] },
    { id: 4, name: "expired", type: DEFAULT, signers: [0], validUntil: LATEST - 1 },
    { id: 5, name: "deploys", type: variant("CreateContract", nativeToScVal(new Uint8Array(32))), signers: [0] },
  ];
  assert.deepEqual(await stoppedBy(t, ...harmless), []);
});

test("a rule still counts in its last ledger", async (t) => {
  const last = { id: 1, name: "last", type: DEFAULT, signers: [0], validUntil: LATEST };
  assert.deepEqual(await stoppedBy(t, last), [{ id: 1, name: "last", certain: true }]);
});

test("a rule the ledger does not show is never taken as a missing one", async (t) => {
  const spare = { id: 1, name: "archived", type: DEFAULT, signers: [0] };
  await assert.rejects(check(t, accountWith([MAIN, spare], { hidden: [1] })), /1 of 2 rules/);
});

test("an account of another kind is refused", async (t) => {
  await assert.rejects(check(t, []), /not an OpenZeppelin smart account/);
});

const OLD_PHONE = { id: 1, name: "old phone", type: DEFAULT, signers: [0] };
const OLD_LAPTOP = { id: 3, name: "old laptop", type: callTo(TOKEN), signers: [1] };
const LIMITED = { id: 4, name: "limit", type: DEFAULT, signers: [0], policies: [OTHER_POLICY] };

/** Closes the rules of an account whose owner answers with `answer`. */
async function close(t, others, answer, works = true) {
  let rules = [MAIN, ...others];
  const ledger = { entries: accountWith(rules) };
  const asked = [];
  const closed = [];
  const error = await closeOpenRules(await rpc(t, ledger), ACCOUNT, WATCHED, {
    agree(open) {
      asked.push(open.map(({ name }) => name));
      return answer;
    },
    async close(id) {
      closed.push(id);
      if (!works) return;
      rules = rules.filter((rule) => rule.id !== id);
      ledger.entries = accountWith(rules);
    },
  }).then(() => null, (error) => error);
  return { asked, closed, error };
}

test("rules that pay with one key are closed once their owner agrees", async (t) => {
  const { asked, closed, error } = await close(t, [OLD_PHONE, OLD_LAPTOP], true);
  assert.equal(error, null);
  assert.deepEqual(asked, [["old phone", "old laptop"]]);
  assert.deepEqual(closed, [1, 3]);
});

test("without the owner's yes nothing is closed and the subscription stops", async (t) => {
  const { asked, closed, error } = await close(t, [OLD_PHONE], false);
  assert.ok(error instanceof OpenRules);
  assert.equal(asked.length, 1);
  assert.deepEqual(closed, []);
});

test("a rule that cannot be judged is shown, never closed", async (t) => {
  const { asked, closed, error } = await close(t, [OLD_PHONE, LIMITED], true);
  assert.deepEqual(error.rules.map(({ name }) => name), ["old phone", "limit"]);
  assert.deepEqual(asked, []);
  assert.deepEqual(closed, []);
});

test("a rule that is still there after its closing stops the subscription", async (t) => {
  const { error } = await close(t, [OLD_PHONE], true, false);
  assert.deepEqual(error.rules.map(({ id }) => id), [1]);
});

test("an account without such a rule is not asked anything", async (t) => {
  assert.deepEqual(await close(t, [], true), { asked: [], closed: [], error: null });
});

test("the main rule cannot be removed", () => {
  assert.throws(() => removeRule(ACCOUNT, 0), /main rule/);
  assert.equal(removeRule(ACCOUNT, 1).body.type, "invokeHostFunction");
});
