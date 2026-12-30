import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import worker from "../worker.js";

const env = {
  TICK_URL: "https://site.example/api/tick",
  TICK_SECRET: "tick",
  WATCH_URL: "https://github.example/dispatches",
  GITHUB_TOKEN: "token",
  PACKAGES: ["@scope/wallet", "wallet"],
};
const at = (minute) => ({ scheduledTime: minute * 60_000 });

/**
 * Answers all hosts and lists whom the worker called and after how many seconds. `changes` holds the
 * names that npm changed, by the second.
 */
function answer(t, { statusOf = () => 200, changes = {} } = {}) {
  const called = [];
  const asked = [];
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (url, { headers }) => {
    const status = statusOf(url);
    const seconds = Date.now() / 1_000;
    if (url.startsWith("https://replicate.npmjs.com/")) {
      asked.push(url);
      const since = Number(new URL(url).searchParams.get("since") ?? NaN);
      if (Number.isNaN(since)) return new Response(`{"update_seq":${1_000 + seconds}}`, { status });
      const results = Object.entries(changes)
        .filter(([second]) => 1_000 + Number(second) > since && Number(second) <= seconds)
        .map(([second, id]) => ({ seq: 1_000 + Number(second), id, changes: [] }));
      return new Response(JSON.stringify({ results, last_seq: 1_000 + seconds }), { status });
    }
    called.push([new URL(url).hostname, headers.authorization, seconds]);
    const body = status === 204 ? null : JSON.stringify({ status: "ok", problems: [] });
    return new Response(body, { status });
  });
  const run = async (minute, settings = env) => {
    const start = Date.now();
    let ended = false;
    const running = worker.scheduled(at(minute), settings).finally(() => (ended = true));
    running.catch(() => {});
    while (!ended) {
      for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
      if (!ended) t.mock.timers.tick(1_000);
    }
    assert.ok(Date.now() - start < 60_000, "the next run starts after a minute");
    return running;
  };
  return { called, asked, run };
}

test("Vercel is called every minute, GitHub every fifth, each with its own secret", async (t) => {
  const { called, run } = answer(t, { statusOf: (url) => (url === env.WATCH_URL ? 204 : 200) });
  for (let minute = 1; minute <= 5; minute++) await run(minute);
  assert.equal(called.filter(([host]) => host === "site.example").length, 5);
  assert.deepEqual(called.at(-1).slice(0, 2), ["github.example", "Bearer token"]);
  assert.equal(called.length, 6);
});

test("a change of a watched package wakes Vercel within five seconds", async (t) => {
  const changes = { 3: "unrelated", 12: "not-a-wallet", 22: "@scope/wallet", 41: "wallet" };
  const { called, asked, run } = answer(t, { changes });
  await run(1);
  assert.deepEqual(called.map(([host, , seconds]) => [host, seconds]), [
    ["site.example", 0],
    ["site.example", 25],
    ["site.example", 45],
  ]);
  assert.ok(asked.length + called.length < 50, "Cloudflare's free plan allows 50 requests");
});

test("a change is not lost while npm's list is silent", async (t) => {
  const silent = (url) => url.includes("_changes") && Date.now() >= 10_000 && Date.now() < 30_000;
  const { called, run } = answer(t, {
    changes: { 12: "wallet" },
    statusOf: (url) => (silent(url) ? 503 : 200),
  });
  await run(1);
  assert.deepEqual(called.map(([, , seconds]) => seconds), [0, 30]);
});

test("one silent host does not keep the other asleep", async (t) => {
  const { called, run } = answer(t, { statusOf: (url) => (url === env.TICK_URL ? 500 : 204) });
  await assert.rejects(run(5), /Vercel answered 500/);
  assert.equal(called.length, 2);
});

test("without a GitHub token only Vercel is called", async (t) => {
  const { called, run } = answer(t);
  await run(5, { ...env, GITHUB_TOKEN: undefined });
  assert.equal(called.length, 1);
});

test("the timer follows the packages that the watchers follow", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const { vars } = JSON.parse(read("../wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
  const { packages } = JSON.parse(read("../../../docs/evidence.json"));
  assert.deepEqual(vars.PACKAGES.toSorted(), packages.map(({ name }) => name).toSorted());
});
