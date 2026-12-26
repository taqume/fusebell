/** The version that waits on npm, compared with what the team approved on Stellar. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { DEFAULT_REGISTRY } from "../src/project.js";
import { integrityOf } from "../src/tarball.js";

const bin = fileURLToPath(new URL("../bin/fusebell.js", import.meta.url));
const world = new URL("fake-gate.js", import.meta.url).href;
const fakeNpm = fileURLToPath(new URL("fake-stage.js", import.meta.url));
const NAME = "wallet";
const TEAM = "GC6YOU4TQ54LAEHAZT7G2CMVI3ZGU22EKX6HFI36RO773BVHZ3LMOB2Q";
const NOW = "2026-12-20T13:00:00.000Z";
const COUNTS = "2026-12-20T12:45:00.000Z";
const ID = "0d9a1f34-5b7c-4e21-9a60-1c2d3e4f5a6b";
const OTHER_ID = "7e6d5c4b-3a29-4817-8f06-f5e4d3c2b1a0";
const waiting = (version = "1.0.1", extra = {}) => ({
  id: ID,
  packageName: NAME,
  version,
  status: "staged",
  tag: "latest",
  createdAt: "2026-12-20T12:58:00.000Z",
  actor: "GitHub Actions",
  actorType: "trustedPublisher",
  ...extra,
});

/** A package file that holds a manifest and one line of code. */
function writePackage(path, code) {
  const blocks = [];
  // A script that runs would leave a file behind.
  const scripts = { preinstall: "touch ran", install: "touch ran", prepare: "touch ran" };
  const manifest = JSON.stringify({ name: NAME, version: "1.0.1", scripts });
  for (const [name, content] of Object.entries({ "package.json": manifest, "index.js": code })) {
    const header = Buffer.alloc(512);
    header.write(`package/${name}`, 0);
    header.write("0000644\0", 100);
    header.write(content.length.toString(8).padStart(11, "0"), 124);
    header.write("0", 156);
    const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
    body.write(content);
    blocks.push(header, body);
  }
  writeFileSync(path, gzipSync(Buffer.concat([...blocks, Buffer.alloc(1_024)])));
}

/** Runs `fusebell stage` in the team's project, whose approved file holds `ok();`. */
function stage(t, options = {}) {
  const { items = [waiting()], args = [], approvedAt = COUNTS, code = "ok();" } = options;
  const { version, loggedOut, open, closed, noNpm } = options;
  const folder = mkdtempSync(join(tmpdir(), "fusebell-stage-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const [approved, file, log] = ["approved.tgz", "staged.tgz", "calls"].map((n) => join(folder, n));
  writePackage(approved, "ok();");
  writePackage(file, code);
  const [project, path, temporary] = ["project", "bin", "tmp"].map((name) => join(folder, name));
  for (const place of [project, path, temporary]) mkdirSync(place);
  if (!noNpm) symlinkSync(fakeNpm, join(path, "npm"));
  const packages = [
    { name: NAME, rule: "own" },
    { name: "helper", rule: "dependency" },
  ];
  writeFileSync(
    join(project, "fusebell.json"),
    JSON.stringify({ registry: DEFAULT_REGISTRY, team: TEAM, packages }),
  );
  const release = closed ? {} : { approvedAt, integrity: integrityOf(approved) };
  const records = [
    { name: NAME, owner: TEAM, open, releases: approvedAt ? { "1.0.1": release } : {} },
    { name: "helper", owner: TEAM, dependency: true },
  ];
  const result = spawnSync(process.execPath, ["--import", world, bin, "stage", ...args], {
    cwd: project,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: noNpm ? path : [path, process.env.PATH].join(delimiter),
      TMPDIR: temporary,
      FUSEBELL_SECRET: "not a key",
      FUSEBELL_RPC: "https://rpc.example",
      FAKE_WORLD: JSON.stringify({ now: NOW, registry: DEFAULT_REGISTRY, packages: {}, records }),
      FAKE_STAGE: JSON.stringify({ log, version, items, loggedOut, file }),
    },
  });
  const calls = existsSync(log)
    ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    : [];
  // Whatever the answer is: npm is only asked, it sees no key, no script runs and no file stays.
  for (const { args: call, secret } of calls) {
    assert.ok(call[0] === "--version" || ["list", "view", "download"].includes(call[1]), call.join(" "));
    assert.equal(secret, false);
  }
  assert.deepEqual(readdirSync(project), ["fusebell.json"]);
  assert.deepEqual(readdirSync(temporary), []);
  return { ...result, calls, integrity: integrityOf(file) };
}

function refused({ status, stdout, stderr }, reason) {
  assert.equal(stderr, "");
  assert.match(stdout, reason);
  assert.match(stdout, /^STOP {2}Do not approve it/m);
  assert.ok(stdout.includes(`npm stage reject ${ID}`));
  assert.doesNotMatch(stdout, /npm stage approve|^OK/m);
  assert.equal(status, 1);
}

function failed({ status, stdout, stderr }, reason) {
  assert.match(stderr, reason);
  assert.equal(stdout, "");
  assert.equal(status, 2);
}

test("the approved file passes, and the output names npm's own command", (t) => {
  const { status, stdout, stderr, integrity } = stage(t);
  assert.equal(stderr, "");
  assert.equal(
    stdout,
    `wallet@1.0.1 waits on npm
  staged     2026-12-20T12:58:00.000Z by GitHub Actions
  tag        latest
  integrity  ${integrity}

OK  Your team approved this very file on Stellar. Publish it with 2FA:
  npm stage approve ${ID}
`,
  );
  assert.equal(status, 0);
});

test("a file with one other character is refused", (t) => {
  refused(stage(t, { code: "ok()!" }), /wallet@1\.0\.1: another file was approved/);
});

test("a file without an approval that counts is refused", (t) => {
  refused(stage(t, { approvedAt: null }), /wallet@1\.0\.1 is not approved/);
  const young = stage(t, { approvedAt: "2026-12-20T12:45:01.000Z" });
  refused(young, /wallet@1\.0\.1: the approval counts in 1 seconds/);
});

test("a version that was reported, or an open incident, is refused", (t) => {
  refused(stage(t, { closed: true }), /wallet@1\.0\.1 was reported or used before/);
  refused(stage(t, { open: true }), /wallet has an open incident/);
});

test("a file that names another version than npm does is refused", (t) => {
  const items = [waiting("9.9.9")];
  refused(stage(t, { items }), /npm shows wallet@9\.9\.9, but the file is wallet@1\.0\.1/);
});

test("without a waiting version there is nothing to compare", (t) => {
  failed(stage(t, { items: [] }), /No version of wallet waits on npm/);
  failed(stage(t, { args: [OTHER_ID] }), /Not Found/);
});

test("several waiting versions are listed, and one can be named", (t) => {
  const items = [waiting(), waiting("1.0.2", { id: OTHER_ID })];
  const several = stage(t, { items });
  failed(several, /Several versions wait on npm/);
  assert.ok(several.stderr.includes(`fusebell stage ${ID}   wallet@1.0.1`));
  assert.ok(several.stderr.includes(`fusebell stage ${OTHER_ID}   wallet@1.0.2`));
  assert.ok(!several.calls.some(({ args }) => args[1] === "download"));
  assert.equal(stage(t, { items, args: [ID] }).status, 0);
});

test("only an id of npm's form reaches npm or the terminal", (t) => {
  const wrong = stage(t, { args: ["--", "--otp=123456"] });
  failed(wrong, /not a stage id/);
  assert.ok(!wrong.calls.some(({ args }) => args[0] === "stage"));
  failed(stage(t, { items: [waiting("1.0.1", { id: "1 && echo surprise" })] }), /not a stage id/);
});

test("an npm that is too old, missing or logged out is named", (t) => {
  failed(stage(t, { version: "11.14.9" }), /npm 11\.15\.0 or later[^]*11\.14\.9/);
  assert.equal(stage(t, { version: "12.0.0" }).status, 0);
  failed(stage(t, { noNpm: true }), /npm is not installed/);
  failed(stage(t, { loggedOut: true }), /npm login/);
});
