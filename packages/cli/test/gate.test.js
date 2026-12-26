import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildBaseline, judgeDependencies, readLockfile, toBase64 } from "@fusebell/core";
import {
  Account,
  Address,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk/base";
import {
  acceptedExceptions,
  describeReason,
  findToAccept,
  readLockfiles,
} from "../src/gate.js";
import { changedDependencies } from "../src/release.js";
import { integrityOf, readTarball } from "../src/tarball.js";
import { describe, missingInBaseline, unpublishedInBaseline } from "../src/team.js";
import { clean, formatAmount, parseAmount, toJson } from "../src/text.js";

const NOW = Date.parse("2026-12-24T12:00:00Z");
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
      "node_modules/a/node_modules/in": { version: "1.0.0", inBundle: true },
      "node_modules/a/node_modules/out": {
        version: "1.0.0",
        inBundle: true,
        resolved: "https://evil.example/out.tgz",
      },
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
      ["in", "1.0.0", false],
      ["out", "1.0.0", true],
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

test("npm-shrinkwrap.json counts too, whichever of the two npm installs from", () => {
  // npm 11 and older prefer npm-shrinkwrap.json, npm 12 reads package-lock.json only.
  const folder = mkdtempSync(join(tmpdir(), "fusebell-locks-"));
  const names = () => readLockfiles(folder).map(({ name }) => name);
  const write = (file, ...packages) => {
    const entry = { version: "1.0.0", integrity: "sha512-x", resolved: "https://registry.npmjs.org/x" };
    const entries = packages.map((name) => [`node_modules/${name}`, entry]);
    writeFileSync(join(folder, file), JSON.stringify({ packages: Object.fromEntries(entries) }));
  };
  assert.throws(names, /No package-lock.json/);
  write("npm-shrinkwrap.json", "shared", "hidden");
  assert.deepEqual(names(), ["shared", "hidden"]);
  write("package-lock.json", "shared", "other");
  assert.deepEqual(names(), ["shared", "hidden", "other"]);
});

test("a package of a workspace is judged by the lock file of its repository, and no further up", () => {
  const above = mkdtempSync(join(tmpdir(), "fusebell-gate-"));
  const root = join(above, "repository");
  const folder = join(root, "packages", "cli");
  mkdirSync(folder, { recursive: true });
  const write = (place, name) => {
    const entry = { version: "1.0.0", integrity: "sha512-x", resolved: "https://registry.npmjs.org/x" };
    const packages = { [`node_modules/${name}`]: entry };
    writeFileSync(join(place, "package-lock.json"), JSON.stringify({ packages }));
  };
  const names = () => readLockfiles(folder).map(({ name }) => name);
  write(above, "stranger");
  assert.throws(names, /No package-lock.json/, "without a repository, only this folder counts");
  mkdirSync(join(root, ".git"));
  assert.throws(names, /No package-lock.json/, "a file outside the repository does not count");
  write(root, "shared");
  assert.deepEqual(names(), ["shared"]);
  write(folder, "own");
  assert.deepEqual(names(), ["own"]);
});

test("young, unknown and foreign dependencies stop a release", () => {
  const release = (hours, integrity = "sha512-x") => ({
    publishedAt: hours === null ? null : new Date(NOW - hours * 3_600_000),
    integrity,
  });
  const releases = new Map([
    ["old@1.0.0", release(72)],
    ["young@1.0.0", release(71.9)],
    ["swapped@1.0.0", release(100, "sha512-npm")],
    ["undated@1.0.0", release(null)],
    ["bundled@1.0.0", release(100)],
  ]);
  const dependencies = [
    dependency("swapped"),
    dependency("old", { integrity: null }),
    dependency("undated"),
    dependency("bundled", { integrity: null, bundled: true }),
    dependency("old"),
    dependency("young"),
    dependency("gone"),
    dependency("git", { outside: true }),
  ];
  const judge = (accepted) =>
    judgeDependencies(dependencies, { releases, accepted, now: NOW }).map(describeReason);
  assert.deepEqual(judge(new Set()), [
    "swapped@1.0.0: the lock file does not name the file npm lists",
    "old@1.0.0: the lock file does not name the file npm lists",
    "undated@1.0.0 is 0 hours old, 72 are required",
    "young@1.0.0 is 71 hours old, 72 are required",
    "gone@1.0.0 is not on npm",
    "git@1.0.0 does not come from npm's registry",
  ]);
  assert.equal(judge(new Set(["young@1.0.0:sha512-x"])).length, 5);
  assert.equal(judge(new Set(["young@1.0.0:sha512-y"])).length, 6, "another file is not accepted");
});

test("a new dependency of any kind is shown before an approval", () => {
  const before = { dependencies: { a: "1.0.0" }, optionalDependencies: { b: "1.0.0" } };
  const after = {
    dependencies: { a: "1.0.0", c: "2.0.0" },
    optionalDependencies: { b: "1.0.1" },
    peerDependencies: { a: "1.0.0" },
  };
  assert.deepEqual(changedDependencies(before, after), [
    "c@2.0.0",
    "b@1.0.1 (optionalDependencies)",
    "a@1.0.0 (peerDependencies)",
  ]);
  assert.deepEqual(changedDependencies(null, { dependencies: { a: "1.0.0" } }), ["a@1.0.0"]);
});

test("one exception covers a dependency and its bundled copy", () => {
  const young = dependency("young");
  const copy = dependency("young", { integrity: null, bundled: true });
  assert.equal(findToAccept([copy, young], "young@1.0.0"), young);
  assert.throws(() => findToAccept([copy], "young@1.0.0"), /no integrity/);
  const other = dependency("young", { integrity: "sha512-y" });
  assert.throws(() => findToAccept([young, other], "young@1.0.0"), /different copies/);
  const releases = new Map([["young@1.0.0", { publishedAt: new Date(NOW), integrity: "sha512-x" }]]);
  const judge = (accepted) =>
    judgeDependencies([young, copy], { releases, accepted: new Set(accepted), now: NOW });
  assert.equal(judge([]).length, 2);
  assert.deepEqual(judge(["young@1.0.0:sha512-x"]), []);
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
  assert.deepEqual(missingInBaseline(baseline, ["1.0.0", "1.0.2"]), ["1.0.2"]);
});

test("a member signs only a plain team call that is shown in full", () => {
  const team = Keypair.random().publicKey();
  const registry = StrKey.encodeContract(Buffer.alloc(32, 1));
  const bytes = (text) => nativeToScVal(Buffer.from(text), { type: "bytes" });
  const args = [bytes("wallet"), Address.fromString(team).toScVal()];
  const build = ({ method = "leave", source, fee = "100", ...rest } = {}) =>
    new TransactionBuilder(new Account(team, "1"), { fee, networkPassphrase: "test" })
      .addOperation(
        Operation.invokeContractFunction({
          contract: registry,
          function: method,
          args: rest.args ?? args,
          source,
        }),
      )
      .setTimeout(60)
      .build();
  const show = (options) => describe(build(options), { registry, team });
  assert.match(show().lines.join("\n"), /leave on C.*wallet.*network fee {7}up to 0\.00001 XLM/s);
  const integer = (value, type) => nativeToScVal(value, { type });
  const rule = [...args, bytes("33684726"), bytes(""), integer(500_000_000n, "i128"), integer(1_800n, "u64")];
  const shown = show({ method: "watch", args: rule }).lines.join("\n");
  assert.match(shown, /repository +33684726\n/);
  assert.match(shown, /fee +50 XLM\n  challenge window +1800 seconds/);
  assert.throws(() => show({ method: "add_key" }), /not a Fusebell team transaction/);
  assert.throws(() => show({ method: "toString" }), /not a Fusebell team transaction/);
  assert.throws(() => show({ args: [...args, bytes("x")] }), /not a Fusebell team transaction/);
  assert.throws(() => show({ source: Keypair.random().publicKey() }), /another registry or team/);
  assert.throws(() => show({ fee: "100000001" }), /network fee/);
});

test("text from npm cannot reorder or hide what a terminal shows", () => {
  const text = "a\u202eb\u009bc\u2066";
  assert.equal(clean(text), "abc");
  assert.equal(toJson({ text }), '{"text":"a\\u202eb\\u009bc\\u2066"}');
  assert.deepEqual(JSON.parse(toJson({ text }, 2)), { text });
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
