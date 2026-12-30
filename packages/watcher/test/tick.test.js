import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CallRefused, REKOR_KEY, publicKeyPoint } from "@fusebell/core";
import { folderStore, memoryStore, tick } from "../dist/index.js";

const OWNER = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const START = Date.parse("2026-12-24T12:00:00Z");
const LAG = 900;
const WINDOW = 1800;

const fixture = (file) =>
  JSON.parse(
    readFileSync(new URL(`../../core/test/fixtures/${file}`, import.meta.url), "utf8"),
  );
const attestations = fixture("stellar-sdk-17.5.0.attestations.json");
const genuine = fixture("stellar-sdk-17.5.0.json");

const npmKey = generateKeyPairSync("ec", { namedCurve: "P-256" });
const spki = npmKey.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const INTEGRITY = `sha512-${Buffer.alloc(64, 7).toString("base64")}`;

/** npm with one package. `publish` signs releases with a key of our own. */
function fakeNpm(name) {
  const npm = { down: false, requests: [], records: {}, versions: {}, time: {}, tags: {}, keys: [spki] };
  npm.publish = (version, at, integrity = INTEGRITY) => {
    const sig = sign("sha256", `${name}@${version}:${integrity}`, npmKey.privateKey);
    npm.versions[version] = {
      name,
      version,
      dist: { integrity, signatures: [{ keyid: "test", sig: sig.toString("base64") }] },
    };
    npm.time[version] = new Date(at).toISOString();
    npm.tags.latest = version;
  };
  npm.fetch = async (url) => {
    const path = String(url).replace("https://registry.npmjs.org/", "");
    npm.requests.push(path);
    if (npm.down) throw new TypeError("fetch failed");
    if (path === "-/npm/v1/keys") {
      return Response.json({ keys: npm.keys.map((key) => ({ keyid: "test", key, expires: null })) });
    }
    if (path.startsWith("-/package/")) return Response.json(npm.tags);
    if (path.startsWith("-/npm/v1/attestations/")) {
      const record = npm.records[path.slice(path.lastIndexOf("@") + 1)];
      return record ? Response.json(record) : new Response("{}", { status: 404 });
    }
    return Response.json({ name, versions: npm.versions, time: npm.time, "dist-tags": npm.tags });
  };
  return npm;
}

/** A registry with one record. Refuses second reports like the real one. */
function fakeChain({ window = null, repository = "33684726", baseline = [], builtInKey = spki, extraKeys = [] } = {}) {
  const releases = new Map();
  const chain = { sent: [], beats: [], pending: 0, clock: () => START, down: false };
  const entry = (version) =>
    releases.get(version) ?? { violation: false, sound: null, approval: null, claim: null };
  const act = async (what, version, change) => {
    // Two watchers read the same state before either transaction lands.
    await new Promise((resolve) => setImmediate(resolve));
    change(entry(version));
    chain.sent.push([what, version]);
    return {
      hash: `${what}-${version}`,
      succeeded: true,
      ledger: 1,
      closedAt: new Date(chain.clock()),
      fee: 1n,
      errors: [],
    };
  };
  const refuse = (code) => {
    throw new CallRefused([code], "");
  };
  chain.set = (version, state) => releases.set(version, { ...entry(version), ...state });
  chain.api = {
    config: async () => {
      if (chain.down) throw new Error("RPC unreachable");
      return {
        npmKey: publicKeyPoint(builtInKey),
        rekorKey: publicKeyPoint(REKOR_KEY),
        token: "",
        approvalLag: LAG,
      };
    },
    record: async () => ({
      window,
      repository,
      fee: 1n,
      pot: 1n,
      count: 0,
      open: false,
      paid: false,
      pending: 0,
      extraKeys,
      inBaseline: (version) => baseline.includes(version),
    }),
    releases: async (_, versions) => new Map(versions.map((v) => [v, structuredClone(entry(v))])),
    sealedAt: async () => chain.sealedAt ?? null,
    report: (proof, timeProof) =>
      act("report", proof.version, (state) => {
        if (state.violation || state.sound) refuse(13);
        chain.lastReport = { proof, timeProof };
        chain.set(proof.version, { violation: true });
      }),
    accuse: (proof) =>
      act("accuse", proof.version, (state) => {
        if (state.claim) refuse(19);
        const at = chain.clock() / 1000;
        const { integrity } = proof;
        chain.set(proof.version, { claim: { at, integrity, hunter: OWNER, deposit: 1n } });
      }),
    refute: (_, version) =>
      act("refute", version, () => chain.set(version, { sound: chain.get?.(version)?.claim?.integrity ?? "sound", claim: null })),
    settle: (_, version) =>
      act("settle", version, () => chain.set(version, { violation: true, claim: null })),
    heartbeat: async () => chain.beats.at(-1) ?? null,
    beat: async (status, at) => {
      chain.beats.push({ status, at });
    },
  };
  return chain;
}

function setup({ name = "wallet", ...options } = {}) {
  const npm = fakeNpm(name);
  const chain = fakeChain(options);
  const world = { npm, chain, time: START };
  chain.clock = () => world.time;
  world.config = {
    chain: chain.api,
    packages: [{ name, owner: OWNER }],
    evidence: memoryStore(),
    npm: { fetch: npm.fetch },
    now: () => world.time,
  };
  world.tick = (extra) => tick({ ...world.config, ...extra });
  return world;
}

const states = (result) => result.findings.map(({ version, state }) => [version, state]);

test("own package: an unapproved release is reported once", async () => {
  const world = setup({ baseline: ["1.0.0"] });
  world.npm.publish("1.0.0", START - 1e7);
  world.npm.publish("1.0.1", START - 4000);
  const first = await world.tick();
  assert.equal(first.status, "ok", first.problems.join());
  assert.deepEqual(states(first), [["1.0.1", "reported"]]);
  assert.equal(first.findings[0].secondsAfterPublication, 4);
  assert.deepEqual(states(await world.tick()), [["1.0.1", "closed"]]);
  assert.deepEqual(world.chain.sent, [["report", "1.0.1"]]);
});

test("own package: an approval counts only for its file and only after the lag", async () => {
  const at = START / 1000;
  const cases = [
    // [approval time, approved file, publication, expected]
    [at - LAG - 100, INTEGRITY, START - 50_000, "approved"],
    [at - LAG - 100, "sha512-other", START - 50_000, "reported"],
    [at - 10, INTEGRITY, START - 5_000, "reported"],
    // Published before the approval, but npm keeps no dated record of that.
    [at - LAG - 100, INTEGRITY, START - 5e6, "approved"],
  ];
  for (const [approvedAt, integrity, published, expected] of cases) {
    const world = setup();
    world.npm.publish("1.0.1", published);
    world.chain.set("1.0.1", { approval: { at: approvedAt, integrity } });
    assert.deepEqual(states(await world.tick()), [["1.0.1", expected]]);
  }
});

test("own package: npm's dated record exposes a late approval", async () => {
  const { name, version, dist } = genuine;
  const world = setup({ name });
  world.npm.publish(version, START - 5e6, dist.integrity);
  world.npm.records[version] = attestations;
  const approval = { at: START / 1000 - LAG - 1, integrity: dist.integrity };
  world.chain.set(version, { approval });
  assert.deepEqual(states(await world.tick()), [[version, "reported"]]);
  assert.ok(world.chain.lastReport.timeProof);
});

test("own package: a seal from an interrupted round exposes a late approval", async () => {
  const world = setup();
  world.npm.publish("1.0.1", START - 5e6);
  const approvedAt = START / 1000 - LAG - 1;
  world.chain.set("1.0.1", { approval: { at: approvedAt, integrity: INTEGRITY } });
  world.chain.sealedAt = approvedAt + LAG;
  assert.deepEqual(states(await world.tick()), [["1.0.1", "approved"]]);
  world.chain.sealedAt = approvedAt + LAG - 1;
  assert.deepEqual(states(await world.tick()), [["1.0.1", "reported"]]);
});

test("dependency: a record npm lists but does not deliver never leads to a claim", async () => {
  const world = setup({ window: WINDOW });
  world.npm.publish("2.0.0", START - 1e6);
  world.npm.versions["2.0.0"].dist.attestations = {};
  const evidence = memoryStore();
  assert.match((await world.tick({ evidence })).problems[0], /does not deliver/);
  // Still true once npm has removed the release.
  delete world.npm.versions["2.0.0"];
  assert.match((await world.tick({ evidence })).problems[0], /does not deliver/);
  assert.deepEqual(world.chain.sent, []);
});

test("a late signature is found in the next round", async () => {
  const world = setup();
  const memory = new Map();
  world.npm.publish("1.0.1", START - 4000);
  const { dist } = world.npm.versions["1.0.1"];
  const { signatures } = dist;
  dist.signatures = [null];
  assert.equal((await world.tick({ memory })).status, "degraded");
  dist.signatures = signatures;
  assert.deepEqual(states(await world.tick({ memory })), [["1.0.1", "reported"]]);
});

test("two watchers can share an evidence folder", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "fusebell-")), "evidence");
  const evidence = (version) => ({ name: "wallet", version });
  const versions = Array.from({ length: 40 }, (_, i) => `1.0.${i % 30}`);
  await Promise.all(versions.map((version) => folderStore(path).add(evidence(version))));
  assert.equal((await folderStore(path).load()).length, 30);
});

test("dependency: a missing record is claimed after a minute and settled after the window", async () => {
  const world = setup({ window: WINDOW });
  world.npm.publish("2.0.0", START - 5_000);
  assert.deepEqual(states(await world.tick()), [["2.0.0", "waiting"]]);
  world.time += 60_000;
  assert.deepEqual(states(await world.tick()), [["2.0.0", "accused"]]);
  world.time += 60_000;
  assert.deepEqual(states(await world.tick()), [["2.0.0", "claimed"]]);
  world.time += WINDOW * 1000;
  assert.deepEqual(states(await world.tick()), [["2.0.0", "settled"]]);
  assert.deepEqual(
    world.chain.sent.map(([what]) => what),
    ["accuse", "settle"],
  );
});

test("dependency: a real publish record prevents or refutes a claim", async () => {
  const world = setup({ name: genuine.name, window: WINDOW });
  const { version } = genuine;
  world.npm.publish(version, START - 1e6, genuine.dist.integrity);
  world.npm.records[version] = attestations;
  assert.deepEqual(states(await world.tick()), [[version, "recorded"]]);

  const claim = { at: 0, integrity: genuine.dist.integrity, hunter: OWNER, deposit: 1n };
  world.chain.set(version, { claim });
  assert.deepEqual(states(await world.tick()), [[version, "refuted"]]);
});

test("dependency: a valid record of another repository is claimed", async () => {
  const world = setup({ name: genuine.name, window: WINDOW, repository: "1" });
  const { version } = genuine;
  world.npm.publish(version, START - 1e6, genuine.dist.integrity);
  world.npm.versions[version].dist.attestations = {};
  world.npm.records[version] = attestations;
  assert.deepEqual(states(await world.tick()), [[version, "accused"]]);
  world.time += WINDOW * 1000;
  assert.deepEqual(states(await world.tick()), [[version, "settled"]]);
});

test("dependency: a thief cannot hide behind an unusual record of their own repository", async () => {
  const { version } = genuine;
  const isBuild = ({ predicateType }) => predicateType.includes("slsa.dev");
  const unusual = {
    "written in another way": ({ bundle: { dsseEnvelope: envelope } }) => {
      const statement = JSON.parse(Buffer.from(envelope.payload, "base64"));
      envelope.payload = Buffer.from(JSON.stringify(statement, null, 1)).toString("base64");
    },
    "of a type nobody knows": (build) => (build.predicateType = "https://slsa.dev/provenance/v9"),
    "signed with a key of another kind": ({ bundle }) =>
      (bundle.dsseEnvelope.signatures[0].sig = Buffer.alloc(64, 7).toString("base64")),
  };
  for (const [how, change] of Object.entries(unusual)) {
    const record = structuredClone(attestations);
    change(record.attestations.find(isBuild));
    const run = async (repository) => {
      const world = setup({ name: genuine.name, window: WINDOW, ...(repository && { repository }) });
      world.npm.publish(version, START - 1e6, genuine.dist.integrity);
      world.npm.versions[version].dist.attestations = {};
      world.npm.records[version] = record;
      return { result: await world.tick(), sent: world.chain.sent };
    };
    const foreign = await run("1");
    assert.deepEqual(states(foreign.result), [[version, "accused"]], how);
    const own = await run();
    assert.match(own.result.problems[0], /Unsupported publish record/, how);
    assert.deepEqual(own.sent, [], "a record of the package's own repository is never accused");
  }
});

test("dependency: a build GitHub did not vouch for is claimed", async () => {
  const world = setup({ name: genuine.name, window: WINDOW });
  const { version } = genuine;
  const record = structuredClone(attestations);
  const build = record.attestations.find((a) => a.predicateType.includes("slsa.dev"));
  build.predicateType = "https://slsa.dev/provenance/v0.2";
  world.npm.publish(version, START - 1e6, genuine.dist.integrity);
  world.npm.versions[version].dist.attestations = {};
  world.npm.records[version] = record;
  assert.deepEqual(states(await world.tick()), [[version, "accused"]]);
});

test("dependency: an unreadable record never leads to a claim or a settlement", async () => {
  const broken = structuredClone(attestations);
  for (const { bundle } of broken.attestations) {
    delete bundle.dsseEnvelope.signatures;
    bundle.dsseEnvelope.signatures = [];
  }
  for (const claim of [null, { at: 0, integrity: INTEGRITY, hunter: OWNER, deposit: 1n }]) {
    for (const record of [broken, attestations]) {
      const world = setup({ window: WINDOW });
      world.npm.publish("2.0.0", START - 1e6);
      world.npm.records["2.0.0"] = record;
      world.chain.set("2.0.0", { claim });
      const result = await world.tick();
      assert.equal(result.status, "degraded");
      assert.match(result.problems[0], /Unsupported publish record/);
      assert.deepEqual(world.chain.sent, []);
    }
  }
});

test("dependency: a publish record seen once is never forgotten", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "fusebell-")), "evidence");
  const world = setup({ window: WINDOW });
  world.npm.publish("2.0.0", START - 1_000);
  assert.deepEqual(states(await world.tick({ evidence: folderStore(path) })), [["2.0.0", "waiting"]]);
  world.npm.versions["2.0.0"].dist.attestations = {};
  await world.tick({ evidence: folderStore(path) });
  // npm removes the release, and its records do not answer.
  delete world.npm.versions["2.0.0"];
  world.time += 60_000;
  const { problems } = await world.tick({ evidence: folderStore(path) });
  assert.match(problems[0], /does not deliver/);
  assert.deepEqual(world.chain.sent, []);
});

test("dependency: a claim is refuted even if the release's signature is unreadable", async () => {
  const world = setup({ name: genuine.name, window: WINDOW });
  const { version, dist } = genuine;
  world.npm.publish(version, START - 1e6, dist.integrity);
  world.npm.versions[version].dist.signatures = [];
  world.npm.records[version] = attestations;
  const claim = { at: 0, integrity: dist.integrity, hunter: OWNER, deposit: 1n };
  world.chain.set(version, { claim });
  assert.deepEqual(states(await world.tick()), [[version, "refuted"]]);
});

test("a release that vanished unseen degrades the watcher for a day", async () => {
  const world = setup();
  world.npm.time["1.0.1"] = new Date(START - 3_600_000).toISOString();
  const soon = await world.tick();
  assert.deepEqual(states(soon), [["1.0.1", "lost"]]);
  assert.match(soon.problems[0], /1\.0\.1: npm removed it before/);
  world.time += 86_400_000;
  assert.equal((await world.tick()).status, "ok");
});

test("evidence outlives the release on npm", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "fusebell-")), "a", "evidence");
  const world = setup({ window: WINDOW });
  world.npm.publish("2.0.0", START - 1_000);
  await world.tick({ evidence: folderStore(path) });
  delete world.npm.versions["2.0.0"];
  world.time += 60_000;
  assert.deepEqual(states(await world.tick({ evidence: memoryStore() })), [["2.0.0", "lost"]]);
  assert.deepEqual(states(await world.tick({ evidence: folderStore(path) })), [["2.0.0", "accused"]]);
});

test("a network failure degrades the watcher, and the next round recovers", async () => {
  const world = setup();
  world.npm.publish("1.0.1", START - 4000);
  world.npm.down = true;
  const offline = await world.tick();
  assert.equal(offline.status, "degraded");
  assert.match(world.chain.beats.at(-1).status, /^degraded: /);
  world.npm.down = false;
  assert.deepEqual(states(await world.tick()), [["1.0.1", "reported"]]);
  assert.equal(world.chain.beats.at(-1).status, "ok");

  world.chain.down = true;
  const noChain = await world.tick();
  assert.deepEqual([noChain.status, noChain.findings], ["degraded", []]);
});

test("two watchers at the same time send one successful report", async () => {
  const world = setup();
  world.npm.publish("1.0.1", START - 4000);
  const results = await Promise.all([world.tick(), world.tick({ evidence: memoryStore() })]);
  assert.deepEqual(results.map((r) => r.findings[0].state).sort(), ["contested", "reported"]);
  assert.deepEqual(results.map((r) => r.status), ["ok", "ok"]);
  assert.equal(world.chain.sent.length, 1);
});

test("a signature or signing key the record does not know degrades the watcher", async () => {
  const world = setup();
  world.npm.publish("1.0.1", START - 4000);
  world.npm.versions["1.0.1"].dist.integrity = `sha512-${Buffer.alloc(64, 8).toString("base64")}`;
  const altered = await world.tick();
  assert.match(altered.problems[0], /1\.0\.1: no signature from a key the record knows/);
  assert.deepEqual(world.chain.sent, []);

  world.npm.keys.push(REKOR_KEY);
  assert.ok((await world.tick()).problems.some((text) => /signing key/.test(text)));
});

test("a key the team added counts after its notice, and its evidence is kept until then", async () => {
  const since = START / 1000 + 100;
  const extraKeys = [{ key: publicKeyPoint(spki), since }];
  const world = setup({ builtInKey: REKOR_KEY, extraKeys });
  world.npm.publish("1.0.1", START - 4000);
  const early = await world.tick();
  assert.ok(early.problems.some((text) => /does not count for the record yet/.test(text)));
  delete world.npm.versions["1.0.1"];
  world.time += 100_000;
  assert.deepEqual(states(await world.tick()), [["1.0.1", "reported"]]);
  assert.equal(world.chain.lastReport.proof.keyIndex, 1);
});

test("a key of an unknown type degrades the watcher but does not stop it", async () => {
  const world = setup();
  world.npm.publish("1.0.1", START - 4000);
  world.npm.keys.push("bm90IGEga2V5");
  const result = await world.tick();
  assert.equal(result.status, "degraded");
  assert.deepEqual(states(result), [["1.0.1", "reported"]]);
});

test("a dependency without a publication time still gets its minute", async () => {
  const world = setup({ window: WINDOW });
  world.npm.publish("2.0.0", START);
  world.npm.time["2.0.0"] = "soon";
  assert.deepEqual(states(await world.tick()), [["2.0.0", "waiting"]]);
  world.time += 60_000;
  assert.deepEqual(states(await world.tick()), [["2.0.0", "accused"]]);
});

test("one process reads the full document only when a tag moved or a minute passed", async () => {
  const world = setup();
  const memory = new Map();
  const reads = () => world.npm.requests.filter((path) => path.startsWith("wallet")).length;
  world.npm.publish("1.0.0", START - 1e6);
  await world.tick({ memory });
  await world.tick({ memory });
  assert.equal(reads(), 1);
  world.npm.publish("1.0.1", START);
  await world.tick({ memory });
  assert.equal(reads(), 2);
  world.time += 60_000;
  await world.tick({ memory });
  assert.equal(reads(), 3);
  assert.ok(world.npm.requests.includes("wallet?write=true"));
});

test("the heartbeat is written once a minute", async () => {
  const world = setup();
  await world.tick();
  world.time += 10_000;
  await world.tick();
  assert.equal(world.chain.beats.length, 1);
  world.time += 50_000;
  await world.tick();
  assert.equal(world.chain.beats.length, 2);
});
