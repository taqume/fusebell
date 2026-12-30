/** The steps of a team, run by the real CLI. Nothing reaches a network. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildBaseline, toHex } from "@fusebell/core";
import { Keypair, nativeToScVal, scValToNative } from "@stellar/stellar-sdk/base";
import { projectWith, team, teamCall } from "./team.js";
import { runCli } from "./world.js";

const OWN = "wallet";
const DEPENDENCY = "@stellar/stellar-sdk";
const NOW = "2026-12-20T13:00:00.000Z";
const project = projectWith([OWN, "own"], [DEPENDENCY, "dependency"]);

/** npm's real key, its point as the registry stores it, and a second one. */
const SPKI = [
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEY6Ya7W++7aUPzvMTrezH6Ycx3c+HOKYCcNGybJZSCJq/fd7Qa8uuAKtdIkUQtQiEKERhAmE5lMMJhP8OkDOa2g==",
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE1Olb3zMAFFxXKHiIkQO5cJ3Yhl5i6UPp+IhuteBJbuHcA5UogKo0EWtlWwW6KSaKoTNEYL7JlCQiVnkhBktUgg==",
];
const POINTS = SPKI.map((key) => new Uint8Array(Buffer.from(key, "base64").subarray(-65)));
const npmKeys = (...expires) =>
  expires.map((date, i) => ({ keyid: `SHA256:key-${i}`, key: SPKI[i], expires: date }));

const attestations = JSON.parse(
  readFileSync(
    new URL("../../core/test/fixtures/stellar-sdk-17.5.0.attestations.json", import.meta.url),
    "utf8",
  ),
);
const world = (extra = {}) => ({
  now: NOW,
  accounts: [team.account],
  packages: {
    [OWN]: { time: { "1.0.0": "2026-10-01T00:00:00.000Z", "1.0.1": "2026-12-20T12:00:00.000Z" } },
    [DEPENDENCY]: {
      time: { "17.4.0": "2026-10-01T00:00:00.000Z", "17.5.0": "2026-12-01T00:00:00.000Z" },
      recorded: ["17.5.0"],
    },
  },
  answers: { [`-/npm/v1/attestations/${DEPENDENCY}@17.5.0`]: attestations },
  records: [
    { name: OWN, owner: team.address, baseline: ["1.0.0"] },
    { name: DEPENDENCY, owner: team.address, dependency: true, repository: "33684726", baseline: ["17.4.0"] },
  ],
  ...extra,
});
/** One member prepares a step. The network is asked to simulate it, and stops it there. */
const prepare = (t, args, { scenario, files, ...options } = {}) =>
  runCli(t, args, {
    files: { "fusebell.json": project, ...files },
    scenario: world(scenario),
    key: team.secrets[0],
    ...options,
  });
/** The second member opens the file of the first. */
const sign = (t, method, args, { scenario, timing, key = team.secrets[1], options = [] } = {}) =>
  runCli(t, ["sign", "file", ...options], {
    files: { "fusebell.json": project, file: teamCall(method, args, project, timing) },
    scenario: world(scenario),
    key,
  });
/** Method and arguments of the call in a captured transaction. */
function callIn({ sent }) {
  assert.equal(sent.length, 1);
  const { functionName, args } = sent[0].operations[0].func.invokeContract;
  return [String(functionName), ...args.map((arg) => scValToNative(arg))];
}
const until = (iso) => Date.parse(iso) / 1_000;
const timing = { until: until("2026-12-21T00:00:00.000Z") };

test("a new key of npm is added only if npm lists it, on both members' computers", (t) => {
  const keys = npmKeys(null, null);
  const known = world().records.map((record) => ({ ...record, keys: [toHex(POINTS[0])] }));
  const added = prepare(t, ["add-key", OWN], { scenario: { keys, records: known } });
  assert.match(added.stdout, /npm lists this key as SHA256:key-1\nIt counts seven days from now/);
  const [method, name, owner, key] = callIn(added);
  assert.deepEqual([method, String(Buffer.from(name)), owner], ["add_key", OWN, team.address]);
  assert.equal(toHex(key), toHex(POINTS[1]));

  const both = known.map((record) => ({ ...record, keys: POINTS.map((point) => toHex(point)) }));
  const nothing = prepare(t, ["add-key", OWN], { scenario: { keys, records: both } });
  assert.match(nothing.stdout, /knows every key/);
  assert.deepEqual(nothing.sent, []);

  const opened = (point, listed) => sign(t, "add_key", [OWN, point], { scenario: { keys: listed }, timing });
  const good = opened(POINTS[1], keys);
  assert.match(good.stdout, new RegExp(`npm key +${toHex(POINTS[1])}\n`));
  assert.match(good.stdout, /npm lists this key as SHA256:key-1/);
  assert.match(good.stderr, /Not signed\. Add --yes/);
  const foreign = opened(new Uint8Array(65).fill(4), keys);
  assert.match(foreign.stderr, /npm does not list this signing key\. Not signed/);
  const retired = opened(POINTS[1], npmKeys(null, "2026-01-01T00:00:00.000Z"));
  assert.match(retired.stderr, /npm has retired the key SHA256:key-1\. Not signed/);
  assert.deepEqual([good, foreign, retired].map(({ status, sent }) => [status, sent]), Array(3).fill([2, []]));
});

test("an approval is taken back with a warning if npm has that version", (t) => {
  const approvals = Object.fromEntries(
    ["1.0.1", "1.0.2"].map((version) => [version, { approvedAt: NOW, integrity: `sha512-${version}` }]),
  );
  const [own, dependency] = world().records;
  const scenario = { records: [{ ...own, releases: approvals }, dependency] };
  const waiting = prepare(t, ["revoke", "1.0.2", OWN], { scenario });
  assert.match(waiting.stdout, /approved with the file sha512-1\.0\.2\nnpm has never published wallet@1\.0\.2/);
  assert.deepEqual(callIn(waiting).map((value) => (value instanceof Uint8Array ? String(Buffer.from(value)) : value)), [
    "revoke",
    OWN,
    team.address,
    "1.0.2",
  ]);
  const warning = /! npm published wallet@1\.0\.1 already\. Without its approval, anyone can report it/;
  assert.match(prepare(t, ["revoke", "1.0.1", OWN], { scenario }).stdout, warning);
  assert.match(sign(t, "revoke", [OWN, "1.0.1"], { scenario, timing }).stdout, warning);
  const missing = prepare(t, ["revoke", "1.0.3", OWN], { scenario });
  assert.match(missing.stderr, /wallet@1\.0\.3 has no approval to take back/);
});

test("only a rule for a dependency can end, and both members see npm's newest build", (t) => {
  const ended = prepare(t, ["retire", DEPENDENCY]);
  const shown = /npm still shows builds from the repository of this rule, last @stellar\/stellar-sdk@17\.5\.0/;
  assert.match(ended.stdout, shown);
  assert.equal(callIn(ended)[0], "retire");
  const second = sign(t, "retire", [DEPENDENCY], { timing });
  assert.match(second.stdout, shown);
  assert.match(second.stdout, /for good/);
  const records = world().records.map((record) => ({ ...record, repository: "1" }));
  const moved = sign(t, "retire", [DEPENDENCY], { timing, scenario: { records } });
  assert.match(moved.stdout, /! .* was built by repository 33684726, the rule names 1/);
  const own = prepare(t, ["retire", OWN]);
  assert.match(own.stderr, /wallet is your own package/);
  assert.deepEqual(own.sent, []);
});

test("closing an incident names releases that nobody reported yet", (t) => {
  const [own, dependency] = world().records;
  const cleared = (name, records, packages) =>
    prepare(t, ["clear", name], { scenario: { records, ...(packages && { packages }) } });
  const alarm = cleared(OWN, [own, dependency]);
  assert.match(alarm.stdout, /! Nobody has reported wallet@1\.0\.1/);
  assert.equal(callIn(alarm)[0], "clear", "the team decides");
  assert.match(sign(t, "clear", [OWN], { timing }).stdout, /! Nobody has reported wallet@1\.0\.1/);
  const fine = /Every release on npm is approved, recorded or reported/;
  const reported = { ...own, releases: { "1.0.1": {} } };
  assert.match(cleared(OWN, [reported]).stdout, fine);
  const inTime = { approvedAt: "2026-12-20T11:45:00.000Z", integrity: "sha512-1.0.1" };
  assert.match(cleared(OWN, [{ ...own, releases: { "1.0.1": inTime } }]).stdout, fine);
  const late = { ...inTime, approvedAt: "2026-12-20T11:45:01.000Z" };
  assert.match(cleared(OWN, [{ ...own, releases: { "1.0.1": late } }]).stdout, /! Nobody/);

  assert.match(cleared(DEPENDENCY, [dependency]).stdout, fine, "built by the right repository");
  const elsewhere = cleared(DEPENDENCY, [{ ...dependency, repository: "1" }]);
  assert.match(elsewhere.stdout, /! Nobody has reported @stellar\/stellar-sdk@17\.5\.0/);
  const { time } = world().packages[DEPENDENCY];
  const bare = { [DEPENDENCY]: { time: { ...time, "17.6.0": NOW }, recorded: ["17.5.0"] } };
  assert.match(cleared(DEPENDENCY, [dependency], bare).stdout, /reported @stellar\/stellar-sdk@17\.6\.0\n/);
  const sound = { ...dependency, releases: { "17.6.0": { integrity: "sha512-17.6.0" } } };
  assert.match(cleared(DEPENDENCY, [sound], bare).stdout, fine);
});

test("a file that no ledger would take any more says how to prepare it again", (t) => {
  const old = sign(t, "add_key", [OWN, POINTS[0]], { timing: { until: until(NOW) } });
  assert.match(old.stderr, /more than a day old\. Prepare it again: fusebell add-key/);
  const accounts = [{ ...team.account, sequence: 2 }];
  const passed = sign(t, "clear", [OWN], { timing, scenario: { accounts } });
  assert.match(passed.stderr, /another transaction since\. Prepare it again: fusebell clear/);
  assert.deepEqual([old, passed].map(({ status, sent }) => [status, sent]), Array(2).fill([2, []]));
});

test("only a member can sign, and nobody can sign a list with a version that npm does not show", (t) => {
  const options = ["--yes"];
  const stranger = sign(t, "leave", [OWN], { timing, options, key: Keypair.random().secret() });
  assert.match(stranger.stderr, /is not a signer of G/);
  assert.deepEqual(stranger.sent, []);
  assert.equal(sign(t, "leave", [OWN], { timing, options }).sent.length, 1, "two members are enough");

  const integer = (value, type) => nativeToScVal(value, { type });
  const watch = (versions, repository = "33684726") =>
    sign(
      t,
      "watch",
      [DEPENDENCY, repository, buildBaseline(versions), integer(1n, "i128"), integer(1_800n, "u64")],
      { timing, options },
    );
  const shown = ["17.4.0", "17.5.0"];
  const extra = watch([...shown, "18.0.0"]);
  assert.match(extra.stderr, /1 version\(s\) in the list of old releases are not on npm\. Not signed/);
  assert.match(watch(shown, "1").stderr, /not by 1\. Not signed/);
  const empty = watch([]);
  assert.match(empty.stdout, /! npm lists releases that count as new.*17\.4\.0, 17\.5\.0/);
  assert.deepEqual([extra.sent, watch(shown).sent.length], [[], 1]);
});

const recent = (count, recorded) => {
  const versions = Array.from({ length: count }, (_, i) => `1.0.${i}`);
  const day = (i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString();
  return { time: Object.fromEntries(versions.map((v, i) => [v, day(i)])), recorded: versions.slice(0, recorded) };
};

test("a new team has three members and its own key counts for nothing", (t) => {
  const payer = Keypair.fromSecret(team.secrets[0]);
  const others = team.members.slice(1);
  const start = (members, options = ["--own", OWN], packages = {}) =>
    runCli(t, ["init", ...options, "--members", members.join(",")], {
      scenario: world({ accounts: [{ address: payer.publicKey() }], packages }),
      key: team.secrets[0],
    });
  const { sent, read } = start(others);
  assert.equal(sent.length, 1);
  assert.equal(read("fusebell.json"), null, "the network refused it");
  const [create, ...settings] = sent[0].operations;
  assert.equal(create.type, "createAccount");
  const signers = settings.slice(0, -1).map(({ signer }) => [signer.ed25519PublicKey, signer.weight]);
  assert.deepEqual(signers, team.members.map((member) => [member, 1]));
  const { masterWeight, lowThreshold, medThreshold, highThreshold, source } = settings.at(-1);
  assert.deepEqual([masterWeight, lowThreshold, medThreshold, highThreshold], [0, 2, 2, 2]);
  assert.equal(source, create.destination);

  const stranger = Keypair.random().publicKey();
  for (const members of [others.slice(1), [...others, stranger], [others[0], others[0]], [others[0], "G"]]) {
    const refused = start(members);
    assert.match(refused.stderr, /three different members/);
    assert.deepEqual(refused.sent, []);
  }
  const rare = start(others, ["--dependency", "rare", "--own", ""], { rare: recent(20, 10) });
  assert.match(rare.stdout, /Not added/);
  assert.match(rare.stderr, /No package to protect/);
  assert.deepEqual(rare.sent, []);
});

test("init adds packages to a project, and every old release is on the list it registers", (t) => {
  const packages = { ...world().packages, steady: recent(20, 20) };
  const existing = projectWith([OWN, "own"]);
  const add = (...options) =>
    runCli(t, ["init", ...options], {
      files: { "fusebell.json": existing },
      // Registering a package of our own would wait for its guard release.
      scenario: world({ packages, records: [...world().records, { name: "other", owner: team.address }] }),
      key: team.secrets[0],
    });
  const packagesIn = ({ read }) => JSON.parse(read("fusebell.json")).packages.map(({ name }) => name);
  assert.deepEqual(packagesIn(add("--dependency", "steady")), [OWN, "steady"]);
  assert.deepEqual(packagesIn(add("--own", `other, ${OWN}`)), [OWN, "other"], "none twice");
  const again = add("--dependency", OWN);
  assert.match(again.stderr, /wallet is in fusebell\.json already, with the rule "own"/);
  for (const option of ["--members", "--registry"]) {
    assert.match(add(option, "x").stderr, new RegExp(`exists already\\. ${option} counts only for a new project`));
  }

  // The dependency is in the project but not on Stellar yet.
  const registering = runCli(t, ["init"], {
    files: { "fusebell.json": projectWith([DEPENDENCY, "dependency"]) },
    scenario: world({ records: [] }),
    key: team.secrets[0],
  });
  const [method, , , repository, baseline] = callIn(registering);
  assert.deepEqual([method, String(Buffer.from(repository))], ["watch", "33684726"]);
  assert.equal(toHex(baseline), toHex(buildBaseline(["17.4.0", "17.5.0"])));
});

test("status exits with 1 while an incident is open, also as JSON", (t) => {
  const status = (open, ...options) => {
    const records = world().records.map((record, i) => ({ ...record, open: open && i === 1 }));
    return prepare(t, ["status", ...options], { scenario: { records }, key: undefined });
  };
  assert.equal(status(false).status, 0);
  const open = status(true);
  assert.match(open.stdout, /INCIDENT OPEN/);
  assert.equal(open.status, 1);
  const { status: code, stdout } = status(true, "--json");
  assert.equal(code, 1);
  const { packages, watchers } = JSON.parse(stdout);
  assert.deepEqual(packages.map((entry) => [entry.name, entry.registered, entry.open]), [
    [OWN, true, false],
    [DEPENDENCY, true, true],
  ]);
  assert.deepEqual(watchers, []);
});

test("a command refuses options it does not use", (t) => {
  for (const [args, option] of [
    [["gate", "--json"], "json"],
    [["check", "axios", "--yes"], "yes"],
    [["status", "--once"], "once"],
    [["watch", "--own", "x"], "own"],
  ]) {
    const { status, stderr } = runCli(t, args);
    assert.equal(stderr, `fusebell ${args[0]} does not take --${option}\n`);
    assert.equal(status, 2);
  }
  assert.equal(runCli(t, ["gate", "--help"]).status, 0);
});

test("one round of the watcher exits with 1 if it could not see everything", (t) => {
  const watch = (down) => prepare(t, ["watch", "--once", "--json"], { scenario: { down } });
  const blind = watch(["registry.npmjs.org"]);
  assert.equal(blind.status, 1, blind.stderr);
  assert.equal(JSON.parse(blind.stdout).status, "degraded");
});
