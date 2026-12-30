import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readLockfile } from "@fusebell/core";
import { findPastHijacks as find } from "../build/past.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
/** What the site does with a visitor's file. */
const findPastHijacks = (lockfile, known) => find(readLockfile(lockfile).requests, known);
const groups = JSON.parse(read("../data/past-hijacks.json"));
const HIJACK = { name: "a", version: "1.4.2", published: "2025-09-08" };

/** A project that asks for one range of `a` and has one version of it. */
const ask = (range, locked = "1.4.1", hijack = HIJACK) =>
  findPastHijacks(
    JSON.stringify({
      packages: { "": { dependencies: { a: range } }, "node_modules/a": { version: locked } },
    }),
    [hijack],
  );

test("a range accepts a past hijack exactly when npm would", () => {
  const at = (version) => ({ ...HIJACK, version });
  for (const [range, version, fits] of [
    ["^1.4.0", "1.4.2", true],
    ["^1.4.3", "1.4.2", false],
    ["^2.0.0", "1.4.2", false],
    ["^0.2.2", "0.2.3", true],
    ["^0.2.2", "0.3.0", false],
    ["~1.4.0", "1.4.2", true],
    ["~1.3.0", "1.4.2", false],
    ["1.4.2", "1.4.2", true],
    ["1.4.1", "1.4.2", false],
    ["1", "1.4.2", true],
    ["*", "1.4.2", true],
    [">=1.2 <1.4.2 || ^3.0.0", "1.4.2", false],
    ["^1.4.0", "1.5.0-rc.1", false],
    ["^1.5.0-rc.0", "1.5.0-rc.1", true],
    ["^1.5.0-rc.0", "1.6.0-rc.1", false],
    ["latest", "1.4.2", false],
    ["github:someone/a", "1.4.2", false],
  ]) {
    assert.equal(ask(range, "1.0.0", at(version)).length, Number(fits), `${range} and ${version}`);
  }
});

test("each hijack is named once, with the versions that are locked in its place", () => {
  const packages = {
    "": { devDependencies: { b: "^1.0.0" }, dependencies: { a: "^1.0.0" } },
    "apps/site": { optionalDependencies: { a: "~1.4.0" } },
    "node_modules/a": { version: "1.4.1" },
    "node_modules/b": { version: "1.0.0", dependencies: { a: "^1.3.0" } },
    "node_modules/b/node_modules/a": { version: "1.3.9" },
    "node_modules/c": { version: "1.0.0", dependencies: { a: "0.9.0" } },
    "node_modules/c/node_modules/a": { version: "0.9.0" },
  };
  const found = findPastHijacks(JSON.stringify({ packages }), [HIJACK]);
  assert.deepEqual(found, [{ ...HIJACK, locked: ["1.3.9", "1.4.1"] }]);
});

test("a hijacked version in the lock file is among the locked ones", () => {
  assert.deepEqual(ask("^1.0.0", "1.4.2")[0].locked, ["1.4.2"]);
});

test("an alias counts for the package behind it", () => {
  const packages = {
    "": { dependencies: { old: "npm:a@^1.4.0", a: "npm:@else/a@^1.4.0" } },
    "node_modules/old": { name: "a", version: "1.4.0" },
    "node_modules/a": { name: "@else/a", version: "1.4.0" },
  };
  const found = findPastHijacks(JSON.stringify({ packages }), [HIJACK]);
  assert.deepEqual(found, [{ ...HIJACK, locked: ["1.4.0"] }]);
});

test("what is not installed and what is no range is left out", () => {
  const packages = {
    "": { dependencies: { a: "^1.0.0" }, optionalDependencies: { a: 7 }, devDependencies: null },
  };
  assert.deepEqual(findPastHijacks(JSON.stringify({ packages }), [HIJACK]), []);
});

test("the list has a source for every release and every one whose signature we tried", () => {
  const listed = groups.flatMap(({ source, releases }) => {
    assert.ok(source.startsWith("https://") || read(`../../../${source}`));
    return releases.map(({ name, version, published }) => {
      assert.match(published, /^20\d\d-\d\d-\d\d$/);
      return `${name}@${version}`;
    });
  });
  assert.equal(new Set(listed).size, listed.length, "none twice");
  const tried = read("../../../contracts/registry/testdata/hijacked_releases.tsv").trim().split("\n");
  for (const row of tried) {
    const [name, version] = row.split("\t");
    assert.ok(listed.includes(`${name}@${version}`), `${name}@${version}`);
  }
});
