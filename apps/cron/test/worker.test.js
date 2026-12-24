import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker.js";

const env = {
  TICK_URL: "https://site.example/api/tick",
  TICK_SECRET: "tick",
  WATCH_URL: "https://github.example/dispatches",
  GITHUB_TOKEN: "token",
};
const at = (minute) => ({ scheduledTime: minute * 60_000 });

/** Answers both hosts and lists whom the worker called. */
function answer(t, statusOf = () => 200) {
  const called = [];
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (url, { headers }) => {
    called.push([new URL(url).hostname, headers.authorization]);
    const status = statusOf(url);
    const body = status === 204 ? null : JSON.stringify({ status: "ok", problems: [] });
    return new Response(body, { status });
  });
  return called;
}

test("Vercel is called every minute, GitHub every fifth, each with its own secret", async (t) => {
  const called = answer(t, (url) => (url === env.WATCH_URL ? 204 : 200));
  for (let minute = 1; minute <= 5; minute++) await worker.scheduled(at(minute), env);
  assert.equal(called.filter(([host]) => host === "site.example").length, 5);
  assert.deepEqual(called.at(-1), ["github.example", "Bearer token"]);
  assert.equal(called.length, 6);
});

test("one silent host does not keep the other asleep", async (t) => {
  const called = answer(t, (url) => (url === env.TICK_URL ? 500 : 204));
  await assert.rejects(worker.scheduled(at(5), env), /Vercel answered 500/);
  assert.equal(called.length, 2);
});

test("without a GitHub token only Vercel is called", async (t) => {
  const called = answer(t);
  await worker.scheduled(at(5), { ...env, GITHUB_TOKEN: undefined });
  assert.equal(called.length, 1);
});
