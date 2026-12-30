import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OpenRules,
  UnknownDevices,
  checkOtherRules,
  closeOpenRules,
  readRules,
  removeRule,
} from "@fusebell/core";
import { nativeToScVal } from "@stellar/stellar-sdk/base";
import {
  ACCOUNT,
  BACKUP,
  DEFAULT,
  LAPTOP,
  LATEST,
  MAIN,
  OTHER_POLICY,
  PHONE,
  POLICY,
  SETTINGS,
  THIEF,
  TOKEN,
  accountWith,
  callTo,
  contract,
  rpc,
  variant,
} from "./smart-account.js";

const WATCHED = { policy: POLICY, token: TOKEN, signers: [PHONE, LAPTOP, BACKUP], settings: SETTINGS };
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
    assert.match(error.message, /rule 3 "old phone" allows it without them/);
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
    { id: 2, name: "subscribed", type: DEFAULT, signers: [0, 1], policies: [POLICY], settings: SETTINGS },
    { id: 3, name: "with a limit", type: DEFAULT, signers: [1, 2], policies: [OTHER_POLICY, POLICY], settings: SETTINGS },
    { id: 4, name: "expired", type: DEFAULT, signers: [0], validUntil: LATEST - 1 },
    { id: 5, name: "deploys", type: variant("CreateContract", nativeToScVal(new Uint8Array(32))), signers: [0] },
  ];
  assert.deepEqual(await stoppedBy(t, ...harmless), []);
});

test("two signatures or the policy are no protection if one key is a stranger's", async (t) => {
  // A thief with one device adds a key of their own, or the policy with settings of their own.
  const others = [
    { id: 1, name: "both keys", type: DEFAULT, signers: [0, 3] },
    { id: 2, name: "fusebell", type: DEFAULT, signers: [0, 3], policies: [POLICY], settings: SETTINGS },
    { id: 3, name: "deploys", type: variant("CreateContract", nativeToScVal(new Uint8Array(32))), signers: [3] },
  ];
  const found = await stoppedBy(t, ...others);
  assert.deepEqual(found.map(({ id, certain }) => [id, certain]), [[1, true], [2, true], [3, false]]);
});

test("a rule with the policy has to have the same settings, in any order", async (t) => {
  const rule = (settings) => ({ id: 1, name: "x", type: DEFAULT, signers: [0, 1], policies: [POLICY], settings });
  const turned = { ...SETTINGS, packages: SETTINGS.packages.toReversed() };
  assert.deepEqual(await stoppedBy(t, rule(turned)), []);
  for (const change of [
    { registry: contract() },
    { packages: SETTINGS.packages.slice(1) },
    { packages: SETTINGS.packages.map(({ name }) => ({ name, owner: contract() })) },
    { recipients: [...SETTINGS.recipients, contract()] },
    { dailyLimit: 101n },
    { queueDelay: 59 },
    { token: contract() },
  ]) {
    const found = await stoppedBy(t, rule({ ...SETTINGS, ...change }));
    assert.deepEqual(found, [{ id: 1, name: "x", certain: true }], Object.keys(change)[0]);
  }
});

test("a stranger's device on the main rule stops the subscription", async (t) => {
  const main = { ...MAIN, signers: [0, 1, 3] };
  await assert.rejects(check(t, accountWith([main])), (error) => {
    assert.ok(error instanceof UnknownDevices);
    assert.deepEqual(error.signers, [{ id: 3, ...THIEF }]);
    return true;
  });
  const { rules } = await readRules(await rpc(t, { entries: accountWith([main]) }), ACCOUNT);
  assert.deepEqual(rules[0].signers.map(({ id }) => id), [0, 1, 3]);
});

test("the policy may be on another rule than the first", async (t) => {
  const moved = { id: 2, name: "new main", type: DEFAULT, signers: [0, 1], policies: [POLICY], settings: SETTINGS };
  const server = await rpc(t, { entries: accountWith([MAIN, moved]) });
  await checkOtherRules(server, ACCOUNT, { ...WATCHED, rule: 2 });
  await assert.rejects(checkOtherRules(server, ACCOUNT, { ...WATCHED, rule: 1 }), /has no rule 1/);
  assert.throws(() => removeRule(ACCOUNT, 2, 2), /main rule/);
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
