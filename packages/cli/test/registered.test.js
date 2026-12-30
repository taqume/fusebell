/** The gate in a project that knows nothing of Fusebell, with a dependency whose team registered it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { guardOwner, guardVersion } from "@fusebell/core";
import { DEFAULT_REGISTRY } from "../src/project.js";
import { npmLock, runCli } from "./world.js";

const NAME = "wallet";
const TEAM = "GC6YOU4TQ54LAEHAZT7G2CMVI3ZGU22EKX6HFI36RO773BVHZ3LMOB2Q";
const THIEF = "GA3AXRQUKMN6KCGTWIN7TMO3NI33SXPCSS72DWEDUAEHWZ5KPBOXWWOA";

/** Runs `fusebell gate` where the lock file names `wallet@version`. */
function gate(t, version, { npm = {}, removed, record, records, down, now, project, args = [] } = {}) {
  const time = {
    "1.0.0": "2026-10-01T00:00:00.000Z",
    [guardVersion(TEAM)]: "2026-11-01T00:00:00.000Z",
    "1.0.1": "2026-12-20T12:00:00.000Z",
    ...npm,
  };
  return runCli(t, ["gate", ...args], {
    files: {
      "package-lock.json": npmLock(`${NAME}@${version}`),
      ...(project && { "fusebell.json": project }),
    },
    scenario: {
      now: now ?? "2026-12-20T13:00:00.000Z",
      packages: { [NAME]: { time, removed } },
      records: records ?? [{ name: NAME, owner: TEAM, baseline: ["1.0.0"], ...record }],
      down,
    },
  });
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

test("a second account stops the gate, even after npm removed one, until its release is proven foreign", (t) => {
  const second = guardVersion(THIEF);
  const record = approved(IN_TIME);
  const npm = { [second]: "2026-12-10T00:00:00.000Z" };
  for (const removed of [[], [second], [guardVersion(TEAM)]]) {
    const { status, stdout } = gate(t, "1.0.1", { npm, removed, record });
    assert.match(stdout, /wallet: 2 Stellar accounts claim this package/);
    assert.equal(status, 1);
  }
  const proven = { releases: { ...record.releases, [second]: {} } };
  const settled = gate(t, "1.0.1", { npm, removed: [second], record: proven });
  assert.equal(settled.stdout, `OK  1 dependencies checked\nOK  wallet@1.0.1 was approved by ${TEAM}\n`);
  assert.equal(settled.status, 0);
  const open = gate(t, "1.0.1", { npm, removed: [second], record: { ...proven, open: true } });
  assert.match(open.stdout, /wallet has an open incident on Stellar/);
  assert.equal(open.status, 1);
  // The thief's own record must not be able to say the same about the team.
  const thief = { name: NAME, owner: THIEF, baseline: ["1.0.0"], releases: { [guardVersion(TEAM)]: {} } };
  const team = { name: NAME, owner: TEAM, baseline: ["1.0.0"], ...record };
  const turned = gate(t, "1.0.1", { npm, records: [team, thief] });
  assert.match(turned.stdout, /2 Stellar accounts claim this package/);
});

test("an approval replaces the 72 hours only from a registration of 30 days, or a noted account", (t) => {
  const record = approved(IN_TIME);
  const registeredAt = (at, project) =>
    gate(t, "1.0.1", { npm: { [guardVersion(TEAM)]: at }, record, project });
  const young = registeredAt("2026-11-20T13:00:00.001Z");
  assert.match(young.stdout, /1 hours old, 72 are required/);
  assert.equal(young.status, 1);
  assert.equal(registeredAt("2026-11-20T13:00:00.000Z").status, 0);
  const noted = registeredAt("2026-12-20T10:00:00.000Z", { accounts: { [NAME]: TEAM } });
  assert.equal(noted.status, 0, noted.stdout + noted.stderr);
  const other = registeredAt("2026-11-01T00:00:00.000Z", { accounts: { [NAME]: THIEF } });
  assert.match(other.stdout, new RegExp(`npm links it to ${TEAM}, not to the account in fusebell.json`));
  assert.equal(other.status, 1);
  const wrong = registeredAt("2026-11-01T00:00:00.000Z", { accounts: { [NAME]: "G" } });
  assert.match(wrong.stderr, /names no valid account for wallet/);
  assert.equal(wrong.status, 2);
});

test("a link to an account whose record cannot be read stops the gate and says why", (t) => {
  for (const records of [[], [{ name: NAME, owner: TEAM, dependency: true }]]) {
    for (const version of ["1.0.0", "1.0.1"]) {
      const old = gate(t, version, { records, now: "2026-12-30T00:00:00.000Z" });
      assert.match(old.stdout, new RegExp(`wallet: npm links it to ${TEAM}, .* cannot be read`));
      assert.doesNotMatch(old.stdout, /OK/);
      assert.equal(old.status, 1);
    }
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
  assert.match(stderr, /No fusebell\.json with a team here/);
  assert.equal(status, 2);
});

test("a release that the project's own record proved to be foreign is refused for good", (t) => {
  const project = { registry: DEFAULT_REGISTRY, team: TEAM, packages: [{ name: NAME, rule: "dependency" }] };
  const run = (releases) =>
    runCli(t, ["gate"], {
      files: { "package-lock.json": npmLock(`${NAME}@1.0.1`), "fusebell.json": project },
      scenario: {
        now: "2027-12-30T00:00:00.000Z",
        packages: { [NAME]: { time: { "1.0.1": "2026-12-20T12:00:00.000Z" } } },
        records: [{ name: NAME, owner: TEAM, dependency: true, releases }],
        accounts: [{ address: TEAM }],
      },
    });
  // The incident is closed, and nobody else registered the package.
  const { status, stdout } = run({ "1.0.1": {} });
  assert.match(stdout, /wallet@1\.0\.1 was reported on Stellar/);
  assert.equal(status, 1);
  assert.equal(run({ "1.0.1": { integrity: "sha512-1.0.1" } }).status, 0, "a recorded build is fine");
  assert.equal(run({ "1.0.0": {} }).status, 0, "another version was reported");
});

test("the gate says so where a lock file has no digest that npm knows", (t) => {
  const lock = `__metadata:\n  version: 8\n"${NAME}@npm:^1.0.0":\n  version: 1.0.0\n  resolution: "${NAME}@npm:1.0.0"\n`;
  const { status, stdout } = runCli(t, ["gate"], {
    files: { "yarn.lock": lock },
    scenario: {
      now: "2026-12-20T13:00:00.000Z",
      packages: { [NAME]: { time: { "1.0.0": "2026-10-01T00:00:00.000Z" } } },
    },
  });
  assert.match(stdout, /OK {2}1 dependencies checked\n {4}1 of them by name and version only/);
  assert.equal(status, 0);
});
