import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeDependencies, readLockfile } from "../dist/index.js";

const A = "sha512-YQ==";
const B = "sha512-Yg==";
const ids = (text) =>
  readLockfile(text).dependencies.map(({ name, version, outside, integrity }) =>
    [`${name}@${version}`, outside ? "outside" : integrity].join(" "),
  );
const requests = (text) =>
  readLockfile(text).requests.map(({ name, range, locked }) => `${name}@${range} is ${locked}`);

const npm = (packages) => JSON.stringify({ lockfileVersion: 3, packages });
const resolved = "https://registry.npmjs.org/a/-/a-1.0.0.tgz";

test("npm: every registry package is read, nested ones included", () => {
  const lock = npm({
    "": { name: "wallet", dependencies: { a: "^1.0.0", alias: "npm:real@^3.0.0" } },
    "packages/core": { version: "1.0.0", devDependencies: { git: "github:x/x" } },
    "node_modules/core": { link: true, resolved: "packages/core" },
    "node_modules/a": { version: "1.0.0", integrity: A, resolved, dependencies: { "@s/b": "2" } },
    "node_modules/a/node_modules/@s/b": { version: "2.0.0", integrity: B, resolved },
    "node_modules/alias": { name: "real", version: "3.0.0", integrity: A, resolved },
    "node_modules/git": { version: "1.0.0", resolved: "git+ssh://git@example.com/x.git#1" },
  });
  assert.deepEqual(ids(lock), [`a@1.0.0 ${A}`, `@s/b@2.0.0 ${B}`, `real@3.0.0 ${A}`, "git@1.0.0 outside"]);
  assert.deepEqual([...readLockfile(lock).direct], ["a", "alias", "git"]);
  assert.deepEqual(requests(lock), [
    "a@^1.0.0 is 1.0.0",
    "real@^3.0.0 is 3.0.0",
    "git@github:x/x is 1.0.0",
    "@s/b@2 is 2.0.0",
  ]);
  const twice = npm({
    "node_modules/a": { version: "1.0.0", integrity: A, resolved: "https://evil.example/a" },
    "node_modules/b/node_modules/a": { version: "1.0.0", integrity: A, resolved },
  });
  assert.deepEqual(ids(twice), ["a@1.0.0 outside", `a@1.0.0 ${A}`], "no copy hides another");
});

test("npm: a package without a digest passes only inside a parent that brings it along", () => {
  const releases = new Map(
    ["parent", "listed", "needed", "stranger", "lodash"].map((name) => [
      `${name}@1.0.0`,
      { integrity: A, publishedAt: new Date(0) },
    ]),
  );
  const inside = (extra) => ({ version: "1.0.0", inBundle: true, ...extra });
  const parent = { version: "1.0.0", integrity: A, resolved, bundleDependencies: ["listed"] };
  const judge = (packages) =>
    judgeDependencies(readLockfile(npm(packages)).dependencies, { releases, now: 1e12 }).map(
      ({ kind, id }) => `${kind} ${id}`,
    );
  const real = {
    "node_modules/parent": parent,
    "node_modules/parent/node_modules/listed": inside({ dependencies: { needed: "1" } }),
    "node_modules/parent/node_modules/needed": inside(),
  };
  assert.deepEqual(judge(real), []);
  // npm asks the registry in the project's .npmrc for such an entry, and compares nothing.
  assert.deepEqual(judge({ "node_modules/lodash": inside() }), ["different lodash@1.0.0"]);
  assert.deepEqual(
    judge({ "": { bundleDependencies: ["lodash"] }, "node_modules/lodash": inside() }),
    ["different lodash@1.0.0"],
    "the project itself brings nothing along",
  );
  const added = { ...real, "node_modules/parent/node_modules/stranger": inside() };
  assert.deepEqual(judge(added), ["different stranger@1.0.0"]);
  const digest = { "node_modules/lodash": inside({ integrity: A }) };
  assert.deepEqual(judge(digest), ["different lodash@1.0.0"], "a digest without an address");
});

test("npm: an entry with two digests of the same strength accepts neither file", () => {
  const releases = new Map([["a@1.0.0", { integrity: A, publishedAt: new Date(0) }]]);
  const judge = (integrity) => {
    const { dependencies } = readLockfile(npm({ "node_modules/a": { version: "1.0.0", resolved, integrity } }));
    return judgeDependencies(dependencies, { releases, now: 1e12 }).map(({ kind }) => kind);
  };
  assert.deepEqual(judge(A), []);
  // npm installs a file that fits either of them.
  assert.deepEqual(judge(`${A} ${B}`), ["different"]);
  assert.deepEqual(judge(`${B} ${A}`), ["different"]);
});

test("pnpm: versions 6 and 9 name the same packages", () => {
  const nine = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

catalogs:
  default:
    a:
      specifier: ^1.0.0
      version: 1.0.0

importers:

  .:
    dependencies:
      a:
        specifier: 'catalog:'
        version: 1.0.0(@s/b@2.0.0)
      alias:
        specifier: npm:real@^3.0.0
        version: real@3.0.0
      core:
        specifier: workspace:*
        version: link:packages/core

packages:

  '@s/b@2.0.0':
    resolution: {integrity: ${B}}
    engines: {node: '>=18'}
    cpu: [x64, arm64]
    deprecated: |-
      Use c: it is new
        # and good
    hasBin: true

  a@1.0.0:
    resolution: {integrity: ${A}}
    peerDependencies:
      '@s/b': '*'

  real@3.0.0:
    resolution: {integrity: ${A}, tarball: https://registry.npmjs.org/real/-/real-3.0.0.tgz}

  far@1.0.0:
    resolution: {integrity: ${A}, tarball: https://evil.example/far.tgz}

  git@https://codeload.github.com/x/git/tar.gz/1:
    resolution: {tarball: https://codeload.github.com/x/git/tar.gz/1}
    version: 4.0.0

  local@file:packages/local:
    resolution: {directory: packages/local, type: directory}

snapshots:

  '@s/b@2.0.0': {}

  a@1.0.0(@s/b@2.0.0):
    dependencies:
      '@s/b': 2.0.0

  hidden@1.0.0: {}
`;
  assert.deepEqual(ids(nine), [
    `@s/b@2.0.0 ${B}`,
    `a@1.0.0 ${A}`,
    `real@3.0.0 ${A}`,
    "far@1.0.0 outside",
    "git@4.0.0 outside",
    "hidden@1.0.0 ",
  ]);
  assert.deepEqual([...readLockfile(nine).direct], ["a", "alias", "core"]);
  assert.deepEqual(requests(nine), ["a@catalog: is 1.0.0", "real@^3.0.0 is 3.0.0", "a@^1.0.0 is 1.0.0"]);

  const six = `lockfileVersion: '6.0'

dependencies:
  a:
    specifier: ^1.0.0
    version: 1.0.0(@s/b@2.0.0)

packages:

  /@s/b@2.0.0:
    resolution: {integrity: ${B}}
    dev: false

  /a@1.0.0(@s/b@2.0.0):
    resolution: {integrity: ${A}}
    peerDependencies:
      '@s/b': '*'

  github.com/x/git/1:
    resolution: {tarball: https://codeload.github.com/x/git/tar.gz/1}
    name: git
    version: 4.0.0
`;
  assert.deepEqual(ids(six), [`@s/b@2.0.0 ${B}`, `a@1.0.0 ${A}`, "git@4.0.0 outside"]);
  assert.deepEqual(requests(six), ["a@^1.0.0 is 1.0.0"]);

  const two = `---\nlockfileVersion: '9.0'\npackages:\n\n  pnpm@11.0.0:\n    resolution: {integrity: ${A}}\n\n---\n${nine}`;
  assert.equal(readLockfile(two).dependencies.length, 7, "the document about pnpm itself counts too");
  assert.throws(() => readLockfile("lockfileVersion: 5.4\n"), /pnpm 8 or later/);
});

test("pnpm: a file is refused rather than half understood", () => {
  const file = (packages) => `lockfileVersion: '9.0'\npackages:\n${packages}\n`;
  const good = `  a@1.0.0:\n    resolution: {integrity: ${A}}`;
  assert.equal(ids(file(good)).length, 1);
  for (const [what, packages] of Object.entries({
    "an anchor": `  a@1.0.0: &a\n    resolution: {integrity: ${A}}`,
    "a merge": `  a@1.0.0:\n    <<: *a`,
    "a tag": `  a@1.0.0: !!map {}`,
    "a repeated key": `${good}\n${good}`,
    "a comment behind a value": `  a@1.0.0:\n    resolution: {integrity: ${A}} # x`,
    "a value over two lines": `  a@1.0.0:\n    version: 1.0.0\n      2`,
    "a tab": `  a@1.0.0:\n\tresolution: {integrity: ${A}}`,
    "a digest that is no text": `  a@1.0.0:\n    resolution: {integrity: [${A}]}`,
    "an open brace": `  a@1.0.0:\n    resolution: {integrity: ${A}`,
  })) {
    assert.throws(() => readLockfile(file(packages)), /cannot be read/, what);
  }
  // A carriage return ends a line for pnpm too.
  assert.equal(ids(file(`  a@1.0.0:\r    resolution: {integrity: ${A}}`)).length, 1);
});

test("Yarn 1: aliases, foreign addresses and digests", () => {
  const lock = `# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.
# yarn lockfile v1


"@s/b@^2.0.0", "@s/b@~2.0.1":
  version "2.0.1"
  resolved "https://registry.yarnpkg.com/@s/b/-/b-2.0.1.tgz#aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  integrity ${B}
  dependencies:
    a "^1.0.0"

a@^1.0.0:
  version "1.0.0"
  resolved "https://registry.yarnpkg.com/a/-/a-1.0.0.tgz#a9993e364706816aba3e25717850c26c9cd0d89d"

"alias@npm:real@^3.0.0":
  version "3.0.0"
  resolved "https://registry.npmjs.org/real/-/real-3.0.0.tgz"
  integrity "sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0= ${A}"

far@^1.0.0:
  version "1.0.0"
  resolved "https://evil.example/far.tgz"
  integrity ${A}

"local@link:./local":
  version "0.0.0"
  uid ""
`;
  assert.deepEqual(ids(lock), [
    `@s/b@2.0.1 ${B}`,
    "a@1.0.0 sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0=",
    `real@3.0.0 ${A}`,
    "far@1.0.0 outside",
  ]);
  assert.ok(requests(lock).includes("@s/b@~2.0.1 is 2.0.1"));
  assert.ok(requests(lock).includes("real@^3.0.0 is 3.0.0"));
  for (const extra of ["a@^1.0.0:\n  version \"2.0.0\"\n", "b@1:\n   version \"1\"\n", "  stray\n"]) {
    assert.throws(() => readLockfile(lock + extra), /^Error: Line \d+/);
  }
});

test("Yarn 2 and later: its own checksum is never compared with npm's digest", () => {
  const lock = `# This file is generated by running "yarn install" inside your project.

__metadata:
  version: 8
  cacheKey: 10c0

"@s/b@npm:^2.0.0, @s/b@npm:~2.0.1":
  version: 2.0.1
  resolution: "@s/b@npm:2.0.1"
  dependencies:
    a: "npm:^1.0.0"
  checksum: 10c0/abcdef
  languageName: node
  linkType: hard

"alias@npm:real@^3.0.0":
  version: 3.0.0
  resolution: "real@npm:3.0.0"
  checksum: 10c0/abcdef
  languageName: node
  linkType: hard

"far@npm:1.0.0":
  version: 1.0.0
  resolution: "far@npm:1.0.0::__archiveUrl=https%3A%2F%2Fevil.example%2Ffar.tgz"
  languageName: node
  linkType: hard

"patched@patch:patched@npm%3A5.0.0#~/.yarn/patches/p.patch":
  version: 5.0.0
  resolution: "patched@patch:patched@npm%3A5.0.0#~/.yarn/patches/p.patch::version=5.0.0&hash=1"
  languageName: node
  linkType: hard

"wallet@workspace:.":
  version: 0.0.0-use.local
  resolution: "wallet@workspace:."
  dependencies:
    "@s/b": "npm:^2.0.0"
  languageName: unknown
  linkType: soft
`;
  const { dependencies, direct } = readLockfile(lock);
  assert.deepEqual(
    dependencies.map(({ name, version, outside, ownChecksum = false }) => [name, version, outside, ownChecksum]),
    [
      ["@s/b", "2.0.1", false, true],
      ["real", "3.0.0", false, true],
      ["far", "1.0.0", true, false],
      ["patched", "5.0.0", false, true],
    ],
  );
  assert.deepEqual([...direct], ["@s/b"]);
  assert.ok(requests(lock).includes("@s/b@~2.0.1 is 2.0.1"));
  const facts = (hours) => ({
    releases: new Map([["@s/b@2.0.1", { integrity: B, publishedAt: new Date(1e12 - hours * 3.6e6) }]]),
    now: 1e12,
  });
  const [first] = dependencies;
  assert.deepEqual(judgeDependencies([first], facts(72)), []);
  assert.equal(judgeDependencies([first], facts(71))[0].kind, "young");
});

test("a digest in SHA-1 has to be the one npm lists", () => {
  const dependency = { name: "a", version: "1.0.0", outside: false, bundled: false };
  const release = {
    integrity: A,
    shasum: "a9993e364706816aba3e25717850c26c9cd0d89d",
    publishedAt: new Date(0),
  };
  const judge = (integrity, facts = release) =>
    judgeDependencies([{ ...dependency, integrity }], { releases: new Map([["a@1.0.0", facts]]), now: 1e12 });
  assert.deepEqual(judge("sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0="), []);
  assert.equal(judge("sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J1=")[0].kind, "different");
  assert.equal(judge("sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0=", { ...release, shasum: null })[0].kind, "different");
});

test("another format is refused by name", () => {
  for (const text of [
    "",
    "[]",
    "{}",
    '{"lockfileVersion": 1, "workspaces": {}, "packages": {"a": ["a@1.0.0"]}}',
    '{"version": "5", "npm": {}}',
    "packages: {}",
  ]) {
    assert.throws(() => readLockfile(text), /no lock file that Fusebell reads/, text);
  }
  assert.throws(() => readLockfile('{"lockfileVersion": 1, "dependencies": {}}'), /npm 7 or later/);
});
