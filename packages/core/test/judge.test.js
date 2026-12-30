import assert from "node:assert/strict";
import test from "node:test";
import { createRows } from "../../../scripts/lib/rows.mjs";

const TITLES = { 1: "Accounts", 2: "Claim", 3: "Refusal", 4: "Rent" };
const passes = async () => ({ text: "fine", link: "https://example.org" });
const fails = async () => {
  throw new Error("the ledger is slow\nwith details");
};

test("a run prints every row once and counts against all of them, whatever fails", async () => {
  const lines = [];
  const { row, part, summary } = createRows(TITLES, (line) => lines.push(line.split("\n")[0]));
  await part([1, 2, 3, 4], async () => {
    await row(1, passes);
    await Promise.all([
      part([2, 3], async () => {
        if (!(await row(2, fails))) return;
        await row(3, passes);
      }),
      part([4], fails),
    ]);
  });
  assert.deepEqual(lines.sort(), [
    "FAIL  2  Claim: the ledger is slow",
    "PASS  1  Accounts: fine",
    "SKIP  3  Refusal: a step before it failed",
    "SKIP  4  Rent: the ledger is slow",
  ]);
  assert.deepEqual(summary(), { complete: false, text: "1 of 4 passed, 2 skipped" });
});

test("a run is complete only if every row passed", async () => {
  const { row, summary } = createRows(TITLES, () => {});
  for (const number of [1, 2, 3]) await row(number, passes);
  assert.equal(summary().complete, false);
  await row(4, passes);
  assert.deepEqual(summary(), { complete: true, text: "4 of 4 passed" });
  await assert.rejects(row(5, passes), /no row 5/);
});
