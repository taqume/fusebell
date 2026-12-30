import assert from "node:assert/strict";
import { test } from "node:test";
import { submit } from "@fusebell/core";

const HASH = "ab".repeat(32);

/** A network that takes a transaction and never shows it. `sequence` is where its account stands. */
function silentServer(sequence) {
  return {
    sendTransaction: async () => ({ status: "PENDING", hash: HASH }),
    getTransaction: async () => ({ status: "NOT_FOUND" }),
    getAccount: async () => ({ sequenceNumber: () => sequence }),
  };
}

/** Runs `submit` with a clock that jumps. Returns its error and the seconds it took. */
async function wait(t, sequence) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let error;
  const sending = submit(silentServer(sequence), { source: "G", sequence: "7" }).catch((e) => (error = e));
  while (!error) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(1_000);
  }
  await sending;
  const seconds = Date.now() / 1_000;
  t.mock.timers.reset();
  return { error, seconds };
}

test("a transaction whose place another one took is given up after three ledgers", async (t) => {
  const lost = await wait(t, "7");
  assert.match(lost.error.message, /Another transaction took the place/);
  assert.ok(lost.seconds < 25, `${lost.seconds} s`);
  const late = await wait(t, "6");
  assert.match(late.error.message, /in time/);
  assert.ok(late.seconds >= 120, `${late.seconds} s`);
});
