/** The gate in a project that knows nothing of Fusebell, with a dependency whose team registered it. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { guardOwner, guardVersion } from "@fusebell/core";
import { DEFAULT_REGISTRY } from "../src/project.js";

const bin = fileURLToPath(new URL("../bin/fusebell.js", import.meta.url));
const world = new URL("fake-gate.js", import.meta.url).href;
const NAME = "wallet";
const TEAM = "GC6YOU4TQ54LAEHAZT7G2CMVI3ZGU22EKX6HFI36RO773BVHZ3LMOB2Q";
const THIEF = "GA3AXRQUKMN6KCGTWIN7TMO3NI33SXPCSS72DWEDUAEHWZ5KPBOXWWOA";

/** Runs `fusebell gate` where the lock file names `wallet@version`. */
function gate(t, version, { npm = {}, removed, record, records, down, now, args = [] } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "fusebell-gate-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const integrity = `sha512-${version}`;
  const resolved = `https://registry.npmjs.org/${NAME}/-/${NAME}-${version}.tgz`;
  const lock = { packages: { [`node_modules/${NAME}`]: { version, integrity, resolved } } };
  writeFileSync(join(folder, "package-lock.json"), JSON.stringify(lock));
  const time = {
    "1.0.0": "2026-11-01T00:00:00.000Z",
    [guardVersion(TEAM)]: "2026-12-01T00:00:00.000Z",
    "1.0.1": "2026-12-20T12:00:00.000Z",
    ...npm,
  };
  const scenario = {
    now: now ?? "2026-12-20T13:00:00.000Z",
    registry: DEFAULT_REGISTRY,
    packages: { [NAME]: { time, removed } },
    records: records ?? [{ name: NAME, owner: TEAM, baseline: ["1.0.0"], ...record }],
    down,
  };
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--import", world, bin, "gate", ...args],
    {
      cwd: folder,
      encoding: "utf8",
      env: { ...process.env, FAKE_WORLD: JSON.stringify(scenario), FUSEBELL_RPC: "https://rpc.example" },
    },
  );
  return { status, stdout, stderr };
}

const approved = (approvedAt, integrity = "sha512-1.0.1") => ({
  releases: { "1.0.1": { approvedAt, integrity } },
});
const IN_TIME = "2026-12-20T11:45:00.000Z";

test("an approved release passes at once, and the output names who approved it", (t) => {
  const { status, stdout, stderr } = gate(t, "1.0.1", { record: approved(IN_TIME) });
  assert.equal(stderr, "");
  assert.equal(stdout, `OK  1 dependencies checked\nOK  wallet@1.0.1 was approved by ${TEAM}\n`);
  assert.equal(status, 0);
});

test("a release its team did not approve in time is refused", (t) => {
  const later = { now: "2026-12-30T00:00:00.000Z" };
  const refused = (record) => {
    const { status, stdout } = gate(t, "1.0.1", { record, ...later });
    assert.match(stdout, /wallet@1\.0\.1: its team did not approve this file on Stellar in time/);
    assert.doesNotMatch(stdout, /OK/);
    assert.equal(status, 1);
  };
  refused({});
  refused(approved(IN_TIME, "sha512-other"));
  refused(approved("2026-12-20T11:45:01.000Z"));
});

test("a reported release is refused, however old it is", (t) => {
  const { status, stdout } = gate(t, "1.0.1", {
    record: { releases: { "1.0.1": {} } },
    now: "2027-12-30T00:00:00.000Z",
  });
  assert.match(stdout, /wallet@1\.0\.1 was reported on Stellar/);
  assert.equal(status, 1);
});

test("an open incident stops every version of the package until the team closes it", (t) => {
  // A guard's `panic` opens an incident too. It names no version.
  const { releases } = approved(IN_TIME);
  for (const version of ["1.0.0", "1.0.1"]) {
    const open = gate(t, version, { record: { releases, open: true } });
    assert.match(open.stdout, /wallet has an open incident on Stellar/);
    assert.doesNotMatch(open.stdout, /OK/);
    assert.equal(open.status, 1);
    assert.equal(gate(t, version, { record: { releases } }).status, 0);
  }
});

test("an open incident is never overlooked because Stellar does not answer", (t) => {
  const record = { ...approved(IN_TIME), open: true };
  const { status, stdout } = gate(t, "1.0.1", { record, down: ["rpc.example"] });
  assert.equal(stdout, "");
  assert.equal(status, 2);
});

test("a release older than the record passes, but still has to be old enough", (t) => {
  const { status, stdout } = gate(t, "1.0.0");
  assert.match(stdout, /OK {2}wallet@1\.0\.0 is older than its team's record/);
  assert.equal(status, 0);
  const young = gate(t, "1.0.1", { record: { baseline: ["1.0.0", "1.0.1"] } });
  assert.match(young.stdout, /1 hours old, 72 are required/);
  assert.equal(young.status, 1);
});

test("two accounts that claim one package stop the gate, even after npm removed one", (t) => {
  const second = guardVersion(THIEF);
  const record = approved(IN_TIME);
  const npm = { [second]: "2026-12-10T00:00:00.000Z" };
  for (const removed of [[], [second], [guardVersion(TEAM)]]) {
    const { status, stdout } = gate(t, "1.0.1", { npm, removed, record });
    assert.match(stdout, /wallet: 2 Stellar accounts claim this package/);
    assert.equal(status, 1);
  }
});

test("a registration younger than 72 hours speeds nothing up", (t) => {
  const record = approved(IN_TIME);
  const registeredAt = (at) => gate(t, "1.0.1", { npm: { [guardVersion(TEAM)]: at }, record });
  const young = registeredAt("2026-12-17T13:00:00.001Z");
  assert.match(young.stdout, /1 hours old, 72 are required/);
  assert.equal(young.status, 1);
  assert.equal(registeredAt("2026-12-17T13:00:00.000Z").status, 0);
});

test("a guard release without a record of its own package says nothing", (t) => {
  for (const records of [[], [{ name: NAME, owner: TEAM, dependency: true }]]) {
    const old = gate(t, "1.0.1", { records, now: "2026-12-30T00:00:00.000Z" });
    assert.equal(old.stdout, "OK  1 dependencies checked\n");
    assert.equal(old.status, 0);
    assert.equal(gate(t, "1.0.1", { records }).status, 1, "and it is still too young");
  }
  assert.equal(guardOwner(guardVersion(TEAM)), TEAM);
  assert.equal(guardOwner(`${guardVersion(TEAM).slice(0, -1)}A`), null, "a wrong checksum");
  assert.equal(guardOwner("0.0.0-stage"), null);
});

test("without an answer from npm or Stellar, nothing is called fine", (t) => {
  for (const host of ["registry.npmjs.org", "rpc.example"]) {
    const { status, stdout, stderr } = gate(t, "1.0.1", { record: approved(IN_TIME), down: [host] });
    assert.equal(stdout, "");
    assert.match(stderr, /503/);
    assert.equal(status, 2);
  }
});

test("only a project with a team can approve a file", (t) => {
  const { status, stdout, stderr } = gate(t, "1.0.0", { args: ["wallet-1.0.1.tgz"] });
  assert.equal(stdout, "");
  assert.match(stderr, /No fusebell\.json here/);
  assert.equal(status, 2);
});
