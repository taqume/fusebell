import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const bin = fileURLToPath(new URL("../bin/fusebell.js", import.meta.url));
/** Runs the CLI against canned npm answers. */
const run = (...args) =>
  spawnSync(process.execPath, ["--import", new URL("fake-npm.js", import.meta.url), bin, ...args], {
    encoding: "utf8",
  });

test("a genuine release prints the report and exits with 0", () => {
  const { status, stdout } = run("check", "axios@1.14.0");
  assert.equal(status, 0);
  assert.equal(
    stdout,
    `axios@1.14.0
  npm signature    valid
  publish record   yes
  published        2026-03-27T00:00:00.000Z by alice
  can publish      2 account(s): alice, bob
  coverage         1 of 2 stable releases have a publish record (50%)
  gaps             1 release(s) without one since 1.14.0: 1.15.0
`,
  );
});

test("JSON output keeps its fields", () => {
  const { status, stdout } = run("check", "axios@1.14.0", "--json");
  assert.equal(status, 0);
  assert.deepEqual(Object.keys(JSON.parse(stdout)), [
    "name",
    "version",
    "publishedAt",
    "publishedBy",
    "signatureValid",
    "hasPublishRecord",
    "maintainers",
    "coverage",
    "builtBy",
  ]);
});

test("a wrong signature exits with 1", () => {
  const { status, stdout } = run("check", "axios");
  assert.equal(status, 1);
  assert.match(stdout, /NOT VALID/);
  assert.ok(!stdout.includes("\u001b"), "control characters are removed");
});

test("a check that cannot run exits with 2", () => {
  const cases = [
    [["check", "axios@1.14.1"], /was published on 2026-03-31T00:21:00.000Z and has been removed/],
    [["check", "axios@9.9.9"], /does not exist on npm/],
    [["check", "missing"], /missing is not on npm/],
    [["check", "../x"], /Not a valid package/],
    [["check"], /Usage/],
    [["check", "a", "b"], /Usage/],
    [[], /Usage/],
  ];
  for (const [args, message] of cases) {
    const { status, stderr } = run(...args);
    assert.equal(status, 2, args.join(" "));
    assert.match(stderr, message);
  }
  assert.equal(run("--help").status, 0);
});

test("the GitHub Action runs this very version", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const { version } = JSON.parse(read("../package.json"));
  assert.ok(read("../../../action.yml").includes(`fusebell@${version} gate`));
});
