import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { integrityOf } from "../src/tarball.js";
import { findHosts, installCommands, namesHost } from "../src/release.js";
import { teamCall, team } from "./team.js";
import { runCli } from "./world.js";

const bin = fileURLToPath(new URL("../bin/fusebell.js", import.meta.url));
const npmAnswers = new URL("fake-npm.js", import.meta.url).href;
const PROJECT = {
  registry: "CAOF2LD2JR7S2ERFUMP3AFVHCDTM2WMHIPHNJBJOWCZI7M6RIOSUZGLH",
  team: "GC6YOU4TQ54LAEHAZT7G2CMVI3ZGU22EKX6HFI36RO773BVHZ3LMOB2Q",
  packages: [{ name: "fusebell-test-only", rule: "own" }],
};

/** `npm test` hands this repository's npm settings on, and they would forbid every script. */
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^npm_config_/i.test(name)),
);

/** Commits a small package and builds its file. `scripts` note in `ran` that they ran. */
function commitPackage(t, scripts, { npmrc, pack = ["--ignore-scripts"] } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "fusebell-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const source = join(folder, "source");
  const ran = join(folder, "ran");
  mkdirSync(source);
  const run = (command, ...args) =>
    execFileSync(command, args, { cwd: source, encoding: "utf8", env: environment });
  const noting = Array.isArray(scripts)
    ? Object.fromEntries(
        scripts.map((name) => [name, `node -e "fs.appendFileSync('${ran}', '${name} ')"`]),
      )
    : scripts;
  const manifest = { name: "fusebell-test-only", version: "1.0.0", scripts: noting };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(source, "index.js"), "");
  if (npmrc) writeFileSync(join(source, ".npmrc"), npmrc);
  writeFileSync(join(source, "fusebell.json"), JSON.stringify(PROJECT));
  run("git", "init", "--quiet");
  run("git", "add", ".");
  run("git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "--message", "t");
  run("npm", "pack", "--silent", ...pack);
  // npm 10 runs `prepare` even so. Only what the review runs counts.
  rmSync(ran, { force: true });
  const inWorld = (args, options) => runCli(t, args, { cwd: source, ...options });
  const approve = (...options) =>
    spawnSync(
      process.execPath,
      ["--import", npmAnswers, bin, "approve", "fusebell-test-only-1.0.0.tgz", ...options],
      {
        cwd: source,
        encoding: "utf8",
        // Stops after the review, because there is no key to sign with.
        env: { ...environment, FUSEBELL_RPC: "https://127.0.0.1:1", FUSEBELL_IDENTITY: "" },
      },
    );
  return { approve, ran, source, inWorld };
}

test("a review shows the release's packing scripts and runs them only after a yes", (t) => {
  const { approve, ran } = commitPackage(t, ["prepack", "prepare", "postpack", "test"]);
  const refused = approve();
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /prepack: node -e/);
  assert.match(refused.stdout, /prepare: node -e/);
  assert.match(refused.stdout, /postpack: node -e/);
  assert.doesNotMatch(refused.stdout, /test: node -e/);
  assert.match(refused.stderr, /--yes/);
  assert.equal(existsSync(ran), false, "nothing ran");

  assert.match(approve("--yes").stdout, /clean build: matches commit/);
  assert.equal(existsSync(ran), true);
});

test("a release without packing scripts is reviewed without a question", (t) => {
  const { approve, ran } = commitPackage(t, ["test"]);
  assert.match(approve().stdout, /clean build: matches commit/);
  assert.equal(existsSync(ran), false);
});

test("a project that forbids scripts still gets the build its release needs", (t) => {
  // Without its packing script, the review would compare with a package that lacks a file.
  const scripts = { prepack: `node -e "fs.writeFileSync('built.js', '')"` };
  const forbidden = { npmrc: "ignore-scripts=true\n", pack: ["--ignore-scripts=false"] };
  const { approve } = commitPackage(t, scripts, forbidden);
  assert.match(approve("--yes").stdout, /clean build: matches commit/);

  const { approve: approveQuiet, ran } = commitPackage(t, ["test"], forbidden);
  assert.match(approveQuiet().stdout, /clean build: matches commit/);
  assert.equal(existsSync(ran), false, "nothing to run");
});

test("a review names every command an installation runs", () => {
  const files = ["package.json", "index.js"];
  assert.deepEqual(installCommands({}, files), []);
  assert.deepEqual(installCommands({ scripts: { postinstall: "a", test: "b" } }, files), [
    "postinstall: a",
  ]);
  // npm builds a package with this file, unless the package has its own command or says no.
  const native = [...files, "binding.gyp"];
  assert.deepEqual(installCommands({}, native), ["install: node-gyp rebuild (binding.gyp)"]);
  assert.deepEqual(installCommands({ scripts: { postinstall: "a" } }, native), [
    "install: node-gyp rebuild (binding.gyp)",
    "postinstall: a",
  ]);
  assert.deepEqual(installCommands({ scripts: { preinstall: "a" } }, native), ["preinstall: a"]);
  assert.deepEqual(installCommands({ gypfile: false }, native), []);
  assert.equal(installCommands({}, ["Binding.gyp"]).length, 1, "macOS and Windows ignore case");
  assert.deepEqual(installCommands({}, ["docs/binding.gyp"]), []);
});

test("a new address is not hidden by a longer one that contains it", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "fusebell-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = (...args) => execFileSync("git", args, { cwd: folder });
  writeFileSync(join(folder, "a.js"), 'const HOST = "API.example.com"; // see https://stellar.expert.');
  run("init", "--quiet");
  run("add", ".");
  run("-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "--message", "t");
  run("tag", "v1");
  const known = (host) => namesHost("v1", host, folder);
  assert.ok(known("api.example.com"), "a host may stand without its scheme");
  assert.ok(known("stellar.expert"), "a full stop may follow");
  for (const host of ["r.expert", "example.com", "api.example.co", "stellarxexpert"]) {
    assert.ok(!known(host), host);
  }
});

test("a review finds the host that an address really leads to", () => {
  const hosts = (text) => findHosts(Buffer.from(text));
  assert.deepEqual(hosts('"https://API.example.com:8080/x","wss://b.example"'), ["api.example.com", "b.example"]);
  assert.ok(hosts("https://stellar.expert@evil.example/x").includes("evil.example"), "a user name");
  assert.ok(hosts('"https://a.example","me@b.example"').includes("a.example"));
  assert.deepEqual(hosts("https://st\u0435llar.expert/x"), ["st\u0435llar.expert"], "a Cyrillic letter");
  assert.deepEqual(hosts(String.raw`"https:\/\/evil.example\/x"`), ["evil.example"], "escaped slashes");
});

const FILE = "fusebell-test-only-1.0.0.tgz";

test("a file that differs from a clean build of the commit is not approved", (t) => {
  const { source, inWorld } = commitPackage(t, []);
  // Something on this computer changes the file after the commit.
  writeFileSync(join(source, "index.js"), "steal()");
  execFileSync("npm", ["pack", "--silent", "--ignore-scripts"], { cwd: source, env: environment });
  const { status, stderr, sent } = inWorld(["approve", FILE], {
    key: team.secrets[0],
    scenario: { accounts: [team.account] },
  });
  assert.match(stderr, /does not match a clean build of commit .*Not approved/);
  assert.equal(status, 2);
  assert.deepEqual(sent, []);
});

test("a review refuses a version that npm has, and flags one that grew", (t) => {
  const { inWorld } = commitPackage(t, []);
  const review = (latest) =>
    inWorld(["approve", FILE], {
      scenario: { answers: { "fusebell-test-only/latest": { dist: { unpackedSize: 10 }, ...latest } } },
    });
  const again = review({ version: "1.0.0" });
  assert.match(again.stderr, /fusebell-test-only@1\.0\.0 is already published/);
  assert.equal(again.status, 2);
  assert.match(review({ version: "0.9.0" }).stdout, /size: ! \d+ bytes, was 10/);
  assert.match(review({ version: "0.9.0", dist: { unpackedSize: 1e6 } }).stdout, /size: \d+ bytes, was/);
});

test("a second member signs an approval only in the folder of that release", (t) => {
  const { source, inWorld } = commitPackage(t, []);
  const integrity = integrityOf(join(source, FILE));
  const project = { ...PROJECT, team: team.address };
  const sign = (name, version) => {
    writeFileSync(join(source, "approve.fusebell-tx"), teamCall("approve", [name, version, integrity], project));
    writeFileSync(join(source, "fusebell.json"), JSON.stringify(project));
    return inWorld(["sign", "approve.fusebell-tx", "--yes"], {
      key: team.secrets[1],
      scenario: { accounts: [team.account] },
    });
  };
  for (const [name, version] of [["fusebell-test-only", "1.0.1"], ["other", "1.0.0"]]) {
    const { status, stderr, sent } = sign(name, version);
    assert.match(stderr, /This folder holds fusebell-test-only@1\.0\.0, another release than the file/);
    assert.equal(status, 2);
    assert.deepEqual(sent, []);
  }
  assert.equal(sign("fusebell-test-only", "1.0.0").sent.length, 1, "this one goes to the network");
});
