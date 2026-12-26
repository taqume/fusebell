import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Address, Keypair, Networks, hash, xdr } from "@stellar/stellar-sdk/base";
import {
  NPM_ATTESTATION_KEY,
  REKOR_KEY,
  UnsupportedRecordError,
  authDigest,
  buildBaseline,
  buildVaultAuth,
  compareSigners,
  encodeName,
  getPackage,
  getRelease,
  getTimeProof,
  guardVersion,
  assessDependencyRule,
  isSignedByNpm,
  measureCoverage,
  parseSpec,
  parseBuild,
  parseTimeProof,
  publicKeyPoint,
  readBuildProof,
  readDirectNames,
  readPackages,
  recordId,
  sealHash,
  signerScVal,
  toHex,
  toRawSignature,
  verifyNpmSignature,
  verifyBuildProof,
  verifyTimeProof,
  waitForRelease,
} from "../dist/index.js";

const testdata = new URL("../../../contracts/registry/testdata/", import.meta.url);
const table = (file) =>
  readFileSync(new URL(file, testdata), "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("\t"));
const fromHex = (text) => Uint8Array.from(Buffer.from(text, "hex"));
const fixture = (file) =>
  JSON.parse(readFileSync(new URL(`fixtures/${file}`, import.meta.url), "utf8"));

const OWNER = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const VAULT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

/** Answers requests from a map of path to response. */
const fakeNpm = (routes) => async (url, init) => {
  const path = String(url).replace("https://registry.npmjs.org/", "");
  const route = routes[path];
  if (!route) return new Response("{}", { status: 404 });
  return typeof route === "function" ? route(init) : Response.json(route);
};

test("genuine npm signatures pass and altered ones do not", async () => {
  const [[header], ...rows] = table("npm_signatures.tsv");
  const keys = header.slice(1).split(",").map(fromHex);
  const results = await Promise.all(
    rows.map(async ([name, version, integrity, key, hex]) => {
      const signature = fromHex(hex);
      const release = { name, version, integrity };
      const altered = { ...release, version: `${version}0` };
      return [
        await verifyNpmSignature(keys[key], release, signature),
        await verifyNpmSignature(keys[key], altered, signature),
      ];
    }),
  );
  assert.equal(results.length, 2016);
  assert.ok(results.every(([genuine, altered]) => genuine && !altered));
});

test("DER signatures become the same raw form the contract tests use", () => {
  const release = fixture("stellar-sdk-17.5.0.json");
  const [first] = release.dist.signatures;
  const [, , , expected] = table("publish_records.tsv")[0];
  assert.equal(toHex(toRawSignature(Buffer.from(first.sig, "base64"))), expected);
});

test("malformed DER is refused", () => {
  const der = Buffer.from(fixture("stellar-sdk-17.5.0.json").dist.signatures[0].sig, "base64");
  const longer = Buffer.concat([der, Buffer.from([0])]);
  const wrongTag = Buffer.from(der);
  wrongTag[0] = 0x31;
  const zero = Buffer.from([0x30, 6, 2, 1, 0, 2, 1, 1]);
  for (const bad of [der.subarray(0, 40), longer, wrongTag, zero, Buffer.alloc(0)]) {
    assert.throws(() => toRawSignature(bad), /Malformed/);
  }
});

test("a release is read with its signatures", async () => {
  const document = fixture("stellar-sdk-17.5.0.json");
  const fetch = fakeNpm({ "@stellar%2fstellar-sdk/17.5.0": document });
  const release = await getRelease("@stellar/stellar-sdk", "17.5.0", { fetch });
  assert.equal(release.integrity, document.dist.integrity);
  assert.equal(release.signatures.length, 2);
  assert.equal(release.hasPublishRecord, true);
  await assert.rejects(getRelease("missing", "1.0.0", { fetch }), /404/);
});

test("a package keeps removed versions and honours the etag", async () => {
  const version = (v) => ({ name: "demo", version: v, dist: {} });
  const document = {
    name: "demo",
    maintainers: [{ name: "alice" }],
    time: {
      created: "2025-01-01T00:00:00Z",
      "1.0.1": "2025-01-03T00:00:00Z",
      "1.0.0": "2025-01-02T00:00:00Z",
      "1.0.2": "2025-01-04T00:00:00Z",
    },
    versions: { "1.0.1": version("1.0.1"), "1.0.0": version("1.0.0") },
  };
  const fetch = fakeNpm({
    demo: (init) =>
      init.headers?.["if-none-match"] === '"a"'
        ? new Response(null, { status: 304 })
        : Response.json(document, { headers: { etag: '"a"' } }),
  });
  const pkg = await getPackage("demo", { fetch });
  assert.deepEqual(pkg.maintainers, ["alice"]);
  assert.deepEqual(pkg.releases.map((r) => r.version), ["1.0.0", "1.0.1"]);
  assert.deepEqual(pkg.allVersions, ["1.0.0", "1.0.1", "1.0.2"]);
  assert.equal(await getPackage("demo", { fetch, etag: pkg.etag }), null);
});

test("Sigstore's record is parsed and verified as the contract does it", async () => {
  const path = "-/npm/v1/attestations/@stellar%2fstellar-sdk@17.5.0";
  const fetch = fakeNpm({ [path]: fixture("stellar-sdk-17.5.0.attestations.json") });
  const proof = await getTimeProof("@stellar/stellar-sdk", "17.5.0", { fetch });
  const [name, version, integrity, , envelope, dsse, time, index, set] =
    table("publish_records.tsv")[0];
  assert.deepEqual(
    { ...proof, signedEntryTimestamp: toHex(proof.signedEntryTimestamp) },
    {
      envelopeHash: envelope,
      dsseSignature: dsse,
      integratedTime: BigInt(time),
      logIndex: BigInt(index),
      signedEntryTimestamp: set,
    },
  );
  assert.equal(await getTimeProof("axios", "1.14.1", { fetch }), null);

  const rekor = publicKeyPoint(REKOR_KEY);
  const release = { name, version, integrity };
  assert.equal(await verifyTimeProof(release, proof, rekor), true);
  assert.equal(await verifyTimeProof({ ...release, version: "17.5.1" }, proof, rekor), false);
  const later = { ...proof, integratedTime: proof.integratedTime + 1n };
  assert.equal(await verifyTimeProof(release, later, rekor), false);
});

test("every stored publish record verifies", async () => {
  for (const [name, version, integrity, , envelopeHash, dsseSignature, time, index, set] of table(
    "publish_records.tsv",
  )) {
    const proof = {
      envelopeHash,
      dsseSignature,
      integratedTime: BigInt(time),
      logIndex: BigInt(index),
      signedEntryTimestamp: fromHex(set),
    };
    const release = { name, version, integrity };
    assert.equal(await verifyTimeProof(release, proof, publicKeyPoint(REKOR_KEY)), true, name);
  }
});

test("the build's record is parsed and verified as the contract does it", async () => {
  const build = parseBuild(fixture("stellar-sdk-17.5.0.attestations.json"));
  const proof = readBuildProof(build);
  const [name, version, integrity, , repository, certificate, loggedAt, stamp, statement, signature] =
    table("build_records.tsv")[0];
  assert.equal(build.repository, repository);
  assert.equal(build.repositoryUrl, "https://github.com/stellar/js-stellar-sdk");
  assert.equal(toHex(proof.certificate), certificate);
  assert.equal(proof.loggedAt, BigInt(loggedAt));
  assert.equal(toHex(proof.logSignature), stamp);
  assert.equal(toHex(proof.statement), statement);
  assert.equal(toHex(proof.signature), signature);

  const release = { name, version, integrity };
  assert.equal(await verifyBuildProof(release, proof), true);
  assert.equal(await verifyBuildProof({ ...release, version: "17.5.1" }, proof), false);
  for (const field of ["certificate", "logSignature", "statement", "signature"]) {
    const altered = Uint8Array.from(proof[field]);
    altered[altered.length - 1] ^= 1;
    assert.equal(await verifyBuildProof(release, { ...proof, [field]: altered }), false, field);
  }
});

test("a record without Rekor's signed time is unsupported, not missing", () => {
  const document = fixture("stellar-sdk-17.5.0.attestations.json");
  const record = document.attestations.find((a) => a.predicateType.includes("npm/attestation"));
  delete record.bundle.verificationMaterial.tlogEntries[0].inclusionPromise;
  assert.throws(() => parseTimeProof(document), UnsupportedRecordError);
});

test("baselines are sorted, unique 16-byte digests", () => {
  const baseline = buildBaseline(["1.0.1", "1.0.0", "1.0.1", "2.0.0"]);
  assert.equal(baseline.length, 3 * 16);
  const digests = [0, 16, 32].map((at) => toHex(baseline.slice(at, at + 16)));
  assert.deepEqual(digests, [...digests].sort());
  assert.ok(digests.includes(toHex(hash("1.0.0")).slice(0, 32)));
  assert.equal(buildBaseline([]).length, 0);
});

test("seals and record IDs depend on every part", () => {
  const evidence = {
    name: "axios",
    version: "1.14.1",
    signature: new Uint8Array(64),
    owner: OWNER,
    hunter: OWNER,
    salt: new Uint8Array(32),
  };
  const other = Keypair.random().publicKey();
  const base = toHex(sealHash(evidence));
  const seals = [{ hunter: other }, { owner: other }].map((part) =>
    toHex(sealHash({ ...evidence, ...part })),
  );
  assert.equal(new Set([base, ...seals]).size, 3);
  assert.notEqual(toHex(sealHash({ ...evidence, salt: new Uint8Array(32).fill(1) })), base);
  assert.throws(() => sealHash({ ...evidence, signature: new Uint8Array(63) }));
  assert.notEqual(toHex(recordId("axios", OWNER)), toHex(recordId("axios", other)));
  assert.equal(guardVersion(OWNER).length, 68);
  assert.equal(encodeName("@stellar/stellar-sdk"), "@stellar%2fstellar-sdk");
});

const releases = (count, isMissing) =>
  Array.from({ length: count }, (_, i) => ({
    version: `1.0.${i}`,
    hasPublishRecord: !isMissing(i),
  }));

test("the dependency rule needs 90% coverage over enough stable releases", () => {
  const assess = (list) => assessDependencyRule({ releases: list });
  assert.equal(assess(releases(20, (i) => i > 17)).offered, true);
  assert.equal(assess(releases(20, (i) => i > 16)).offered, false);
  assert.equal(assess(releases(9, () => false)).offered, false);
  assert.equal(assess([]).rate, 0);
  // Releases from before the package had records do not count against it.
  assert.equal(assess(releases(100, (i) => i < 80)).offered, true);
  // A package that recently stopped is refused, however long its good history.
  assert.equal(assess(releases(500, (i) => i >= 490)).offered, false);
});

test("coverage ignores prereleases and reports gaps after the first record", () => {
  const release = (version, hasPublishRecord) => ({ version, hasPublishRecord });
  const list = [
    release("1.0.0", false),
    release("1.1.0", true),
    release("1.2.0-beta.1", false),
    release("1.2.0", false),
    release("1.3.0", true),
  ];
  assert.deepEqual(measureCoverage({ releases: list }), {
    stable: 4,
    recorded: 2,
    firstRecorded: "1.1.0",
    gaps: ["1.2.0"],
  });
});

test("package specs are parsed", () => {
  assert.deepEqual(parseSpec("axios"), { name: "axios", wanted: "latest" });
  assert.deepEqual(parseSpec("@stellar/stellar-sdk@17.5.0"), {
    name: "@stellar/stellar-sdk",
    wanted: "17.5.0",
  });
  for (const bad of ["", "@", "../x", "a/b", "axios@", "a?b"]) assert.throws(() => parseSpec(bad));
});

test("only a key npm used at the time counts", async () => {
  const fetch = fakeNpm({ "x/1": fixture("stellar-sdk-17.5.0.json") });
  const release = { ...(await getRelease("x", "1", { fetch })), publishedAt: new Date("2026-12-02") };
  const point = publicKeyPoint(NPM_ATTESTATION_KEY);
  const key = { id: release.signatures[0].keyId, point, expires: null };
  assert.equal(await isSignedByNpm(release, [key]), true);
  assert.equal(await isSignedByNpm(release, []), false);
  assert.equal(await isSignedByNpm(release, [{ ...key, expires: new Date("2025-01-29") }]), false);
  assert.equal(await isSignedByNpm(release, [{ ...key, expires: new Date("2027-01-01") }]), true);
  assert.equal(await isSignedByNpm({ ...release, integrity: null }, [key]), false);
  assert.equal(await isSignedByNpm({ ...release, name: "y" }, [key]), false);
});

/** What npm showed for our own package: it created 0.0.0-stage, 0.0.1 followed 76 s later. */
const stage = { name: "fusebell", version: "0.0.0-stage", dist: {} };
const first = { name: "fusebell", version: "0.0.1", dist: {} };
const newPackage = (...versions) => ({
  name: "fusebell",
  time: {
    created: "2026-12-23T21:54:53.942Z",
    modified: "2026-12-23T21:56:09.923Z",
    "0.0.0-stage": "2026-12-23T21:54:53.942Z",
    ...(versions.includes(first) && { "0.0.1": "2026-12-23T21:56:09.769Z" }),
  },
  versions: Object.fromEntries(versions.map((v) => [v.version, v])),
});

test("a baseline covers npm's own 0.0.0-stage release", async () => {
  const fetch = fakeNpm({ fusebell: newPackage(stage, first) });
  const pkg = await getPackage("fusebell", { fetch });
  assert.deepEqual(pkg.allVersions, ["0.0.0-stage", "0.0.1"]);
  const baseline = toHex(buildBaseline(pkg.allVersions));
  assert.equal(baseline.length, 2 * 32);
  assert.ok(baseline.includes(toHex(hash("0.0.0-stage")).slice(0, 32)));
});

test("a fresh publication is awaited, not reported as missing", async () => {
  const answers = [
    new Response("{}", { status: 404 }),
    Response.json(newPackage(stage)),
    Response.json(newPackage(stage, first)),
  ];
  let slept = 0;
  const sleep = async (ms) => (slept += ms);
  const fetch = async () => answers.shift();
  const release = await waitForRelease("fusebell", "0.0.1", { fetch, sleep, intervalMs: 5000 });
  assert.equal(release.publishedAt.toISOString(), "2026-12-23T21:56:09.769Z");
  assert.equal(slept, 10_000);

  const never = fakeNpm({ fusebell: newPackage(stage) });
  const options = { fetch: never, sleep, timeoutMs: 20_000 };
  await assert.rejects(waitForRelease("fusebell", "0.0.1", options), /not visible on npm after 20 s/);
  const broken = async () => new Response("", { status: 500 });
  await assert.rejects(waitForRelease("fusebell", "0.0.1", { fetch: broken, sleep }), /500/);
});

test("vault authorization signs one digest and adds the delegated entry", async () => {
  const [classic, phone] = [Keypair.random(), Keypair.random()];
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(VAULT).toScAddress(),
        nonce: xdr.Int64.fromString("7"),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(VAULT).toScAddress(),
          functionName: "transfer",
          args: [],
        }),
      ),
      subInvocations: [],
    }),
  });
  const digests = [];
  const external = {
    kind: "external",
    verifier: VAULT,
    key: phone.rawPublicKey(),
    sign: (digest) => (digests.push(digest), phone.sign(digest)),
  };
  const delegated = { kind: "delegated", address: classic.publicKey(), sign: classic };
  const entries = await buildVaultAuth(entry, {
    vault: VAULT,
    signers: [delegated, external],
    validUntilLedger: 100,
    networkPassphrase: Networks.TESTNET,
  });
  assert.equal(entries.length, 2);
  assert.equal(digests.length, 1);
  assert.equal(digests[0].length, 32);
  assert.notDeepEqual(authDigest(VAULT, hash("a")), authDigest(VAULT, hash("b")));
  assert.notDeepEqual(signerScVal(delegated).toXdr(), signerScVal(external).toXdr());
});

test("signers follow the network's order, not the order of their XDR", () => {
  const external = (...key) => ({ kind: "external", verifier: VAULT, key: Uint8Array.from(key) });
  const delegated = { kind: "delegated", address: OWNER };
  const long = external(1, 1, 1);
  const short = external(2);
  assert.deepEqual([short, long, delegated].sort(compareSigners), [delegated, long, short]);
});

test("a project's own dependencies are told apart from what they bring along", () => {
  const lock = {
    packages: {
      "": { dependencies: { a: "1" }, devDependencies: { b: "1" } },
      "packages/core": { optionalDependencies: { c: "1" } },
      "node_modules/a": { dependencies: { d: "1" } },
    },
  };
  assert.deepEqual([...readDirectNames(JSON.stringify(lock))], ["a", "b", "c"]);
});

test("a package npm does not know is an answer, a busy npm is not", async () => {
  const names = ["known", "unknown", "busy", "known"];
  const routes = {
    known: { name: "known", versions: {} },
    busy: () => new Response("busy", { status: 503 }),
  };
  const answers = [];
  const failures = [];
  const onAnswer = (name, pkg) => answers.push([name, pkg?.name ?? null]);
  await readPackages(names, onAnswer, {
    fetch: fakeNpm(routes),
    onFailure: (name, { status }) => failures.push([name, status]),
  });
  assert.deepEqual(answers.sort(), [["known", "known"], ["unknown", null]]);
  assert.deepEqual(failures, [["busy", 503]]);
  await assert.rejects(readPackages(["busy"], onAnswer, { fetch: fakeNpm(routes) }), /503/);
});
