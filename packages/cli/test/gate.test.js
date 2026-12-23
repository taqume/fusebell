import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildBaseline, toBase64 } from "@fusebell/core";
import { Keypair } from "@stellar/stellar-sdk/base";
import { acceptedExceptions, judgeDependencies, readLockfile } from "../src/gate.js";
import { integrityOf, readTarball } from "../src/tarball.js";
import { unpublishedInBaseline } from "../src/team.js";
import { formatAmount, parseAmount } from "../src/text.js";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const hoursAgo = (hours) => new Date(NOW - hours * 3_600_000).toISOString();
const dependency = (name, extra) => ({
  name,
  version: "1.0.0",
  integrity: "sha512-x",
  outside: false,
  ...extra,
});

test("the lock file yields every registry package, nested ones included", () => {
  const resolved = "https://registry.npmjs.org/a/-/a-1.0.0.tgz";
  const lock = {
    packages: {
      "": { name: "wallet" },
      "packages/core": { version: "1.0.0" },
      "node_modules/core": { link: true, resolved: "packages/core" },
      "node_modules/a": { version: "1.0.0", integrity: "sha512-a", resolved },
      "node_modules/a/node_modules/@s/b": { version: "2.0.0", integrity: "sha512-b", resolved },
      "node_modules/alias": { name: "real", version: "3.0.0", integrity: "sha512-c", resolved },
      "node_modules/git": { version: "1.0.0", resolved: "git+ssh://git@example.com/x.git#1" },
    },
  };
  const found = readLockfile(JSON.stringify(lock));
  assert.deepEqual(
    found.map(({ name, version, outside }) => [name, version, outside]),
    [
      ["a", "1.0.0", false],
      ["@s/b", "2.0.0", false],
      ["real", "3.0.0", false],
      ["git", "1.0.0", true],
    ],
  );
  assert.throws(() => readLockfile("{}"), /too old/);

  const twice = {
    "node_modules/a": { version: "1.0.0", integrity: "sha512-a", resolved: "https://evil.example/a" },
    "node_modules/b/node_modules/a": { version: "1.0.0", integrity: "sha512-a", resolved },
  };
  const copies = readLockfile(JSON.stringify({ packages: twice }));
  assert.deepEqual(copies.map((copy) => copy.outside), [true, false], "no copy hides another");
});

test("young, unknown and foreign dependencies stop a release", () => {
  const publishedAt = new Map([
    ["old@1.0.0", hoursAgo(72)],
    ["young@1.0.0", hoursAgo(71.9)],
  ]);
  const dependencies = [
    dependency("old"),
    dependency("young"),
    dependency("gone"),
    dependency("git", { outside: true }),
  ];
  const judge = (accepted) => judgeDependencies(dependencies, { publishedAt, accepted, now: NOW });
  assert.deepEqual(judge(new Set()), [
    "young@1.0.0 is 71 hours old, 72 are required",
    "gone@1.0.0 is not on npm",
    "git@1.0.0 does not come from npm's registry",
  ]);
  assert.equal(judge(new Set(["young@1.0.0:sha512-x"])).length, 2);
  assert.equal(judge(new Set(["young@1.0.0:sha512-y"])).length, 3, "another file is not accepted");
});

test("an exception needs valid signatures of two members", () => {
  const [a, b, stranger] = Array.from({ length: 3 }, () => Keypair.random());
  const members = [a, b].map((key) => key.publicKey());
  const release = "young@1.0.0:sha512-x";
  const sign = (key, text = release) =>
    toBase64(key.sign(Buffer.from(`fusebell exception ${text}`)));
  const accepted = (signatures) => acceptedExceptions([{ release, signatures }], members).size;
  const [keyA, keyB] = members;
  assert.equal(accepted({ [keyA]: sign(a), [keyB]: sign(b) }), 1);
  assert.equal(accepted({ [keyA]: sign(a) }), 0);
  assert.equal(accepted({ [keyA]: sign(a), [keyB]: sign(a) }), 0);
  assert.equal(accepted({ [keyA]: sign(a), [stranger.publicKey()]: sign(stranger) }), 0);
  assert.equal(accepted({ [keyA]: sign(a), [keyB]: sign(b, "young@1.0.0:sha512-y") }), 0);
});

test("a baseline with a version npm does not show is noticed", () => {
  const baseline = buildBaseline(["1.0.0", "1.0.1", "9.9.9"]);
  assert.equal(unpublishedInBaseline(baseline, ["1.0.0", "1.0.1", "1.0.2"]), 1);
  assert.equal(unpublishedInBaseline(baseline, ["1.0.0", "1.0.1", "9.9.9"]), 0);
});

test("a package file is read without unpacking it", () => {
  const folder = mkdtempSync(join(tmpdir(), "fusebell-"));
  const deep = `lib/${"long-".repeat(20)}/${"name-".repeat(20)}`;
  mkdirSync(join(folder, deep), { recursive: true });
  writeFileSync(join(folder, "package.json"), '{"name":"x","version":"1.0.0"}');
  writeFileSync(join(folder, deep, "ğ.js"), "fetch('https://example.com')");
  writeFileSync(join(folder, "empty.js"), "");
  const packed = spawnSync("npm", ["pack", "--json", "--silent"], { cwd: folder, encoding: "utf8" });
  const [{ filename, integrity }] = Object.values(JSON.parse(packed.stdout));
  const path = join(folder, filename);
  assert.equal(integrityOf(path), integrity);
  const files = readTarball(path);
  assert.deepEqual([...files.keys()].sort(), ["empty.js", `${deep}/ğ.js`, "package.json"].sort());
  assert.equal(String(files.get(`${deep}/ğ.js`)), "fetch('https://example.com')");
});

test("amounts keep seven decimals", () => {
  assert.equal(parseAmount("50"), 500_000_000n);
  assert.equal(parseAmount("0.0000001"), 1n);
  assert.equal(formatAmount(500_000_000n), "50");
  assert.equal(formatAmount(5_000_001n), "0.5000001");
  assert.equal(formatAmount(0n), "0");
  for (const bad of ["", "0", "-1", "1.00000001", "1e5", "x", undefined]) {
    assert.throws(() => parseAmount(bad), /not an amount/);
  }
});
