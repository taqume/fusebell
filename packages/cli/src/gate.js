import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  NpmError,
  fromBase64,
  getPackage,
  guardOwner,
  guardVersion,
  readRecord,
  readRegistryConfig,
  readReleases,
  toBase64,
  utf8,
} from "#core";
import { Keypair } from "#stellar";
import {
  DEFAULT_REGISTRY,
  PROJECT_FILE,
  loadKey,
  readProject,
  server,
  writeProject,
} from "./project.js";
import { integrityOf, readTarball } from "./tarball.js";
import { readSigners } from "./team.js";
import { print } from "./text.js";

/** Most poisoned releases are found and removed within three days. */
const MIN_AGE_HOURS = 72;
const REQUESTS_AT_ONCE = 16;
const EXCEPTION_APPROVALS = 2;
/**
 * npm 11 and older install from the first one if it exists, npm 12 knows the second one only. The
 * version that installs may be another than here, so both have to pass.
 */
export const LOCK_FILES = ["npm-shrinkwrap.json", "package-lock.json"];

/** Every package in the lock file, including indirect ones. */
export function readLockfile(text) {
  const { packages } = JSON.parse(text);
  if (!packages) throw new Error("The lock file is too old. Run npm install with npm 7 or later");
  const found = new Map();
  for (const [path, entry] of Object.entries(packages)) {
    // The project itself, workspaces and links to them come from this repository.
    if (!path.includes("node_modules/") || entry.link) continue;
    const name = entry.name ?? path.slice(path.lastIndexOf("node_modules/") + 13);
    const { version, integrity, resolved } = entry;
    // A bundled copy lies inside its parent's file, so it has no address and digest of its own.
    const bundled = Boolean(entry.inBundle) && !resolved;
    const outside = !resolved?.startsWith("https://registry.npmjs.org/") && !bundled;
    // One version may appear several times. Copies that differ are all judged.
    const dependency = { name, version, integrity: integrity ?? null, outside, bundled };
    found.set(JSON.stringify(dependency), dependency);
  }
  return [...found.values()];
}

/** This folder and those above it, up to the root of the repository. */
function repositoryFolders(folder) {
  const folders = [resolve(folder)];
  while (!existsSync(join(folders.at(-1), ".git"))) {
    const parent = dirname(folders.at(-1));
    // Outside a repository, a lock file further up belongs to something else.
    if (parent === folders.at(-1)) return folders.slice(0, 1);
    folders.push(parent);
  }
  return folders;
}

/** The packages of the nearest lock files. In a workspace they lie in the repository's root. */
export function readLockfiles(folder = ".") {
  const files = repositoryFolders(folder)
    .map((place) => LOCK_FILES.map((name) => join(place, name)).filter(existsSync))
    .find((found) => found.length);
  if (!files) throw new Error("No package-lock.json in this folder or above it in its repository");
  const found = files.flatMap((file) => readLockfile(readFileSync(file, "utf8")));
  return [...new Map(found.map((entry) => [JSON.stringify(entry), entry])).values()];
}

/**
 * Reasons to stop, or an empty list. `releases` maps `name@version` to what npm lists. A release in
 * `vouched` need not be old.
 */
export function judgeDependencies(dependencies, { releases, accepted, vouched = new Set(), now }) {
  const reasons = [];
  for (const { name, version, integrity, outside, bundled } of dependencies) {
    const id = `${name}@${version}`;
    if (accepted.has(`${id}:${integrity}`)) continue;
    if (outside) {
      reasons.push(`${id} does not come from npm's registry`);
      continue;
    }
    const release = releases.get(id);
    if (!release) {
      reasons.push(`${id} is not on npm`);
      continue;
    }
    // The members who accepted npm's file accepted this version, wherever it lies.
    if (bundled && accepted.has(`${id}:${release.integrity}`)) continue;
    if (!bundled && (!integrity || integrity !== release.integrity)) {
      reasons.push(`${id}: the lock file does not name the file npm lists`);
      continue;
    }
    const hours = release.publishedAt ? (now - release.publishedAt.getTime()) / 3_600_000 : 0;
    if (hours < MIN_AGE_HOURS && !vouched.has(id)) {
      reasons.push(`${id} is ${Math.floor(hours)} hours old, ${MIN_AGE_HOURS} are required`);
    }
  }
  return reasons;
}

const exceptionMessage = (text) => Buffer.from(utf8(`fusebell exception ${text}`));

/** Exceptions with two valid signatures of team members. */
export function acceptedExceptions(exceptions, members) {
  const accepted = new Set();
  for (const { release, signatures } of exceptions) {
    const valid = members.filter((member) => {
      const signature = signatures[member];
      return (
        signature &&
        Keypair.fromPublicKey(member).verify(exceptionMessage(release), fromBase64(signature))
      );
    });
    if (valid.length >= EXCEPTION_APPROVALS) accepted.add(release);
  }
  return accepted;
}

/** What npm lists for every dependency that comes from there. */
async function readPackages(dependencies) {
  const names = [...new Set(dependencies.filter((d) => !d.outside).map(({ name }) => name))];
  const packages = [];
  const next = async () => {
    for (let name = names.pop(); name; name = names.pop()) {
      const found = await getPackage(name).catch((error) => {
        if (error instanceof NpmError && error.status === 404) return null;
        throw error;
      });
      if (found) packages.push(found);
    }
  };
  await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, next));
  return packages;
}

/**
 * Exits with 1 if a dependency should wait. Works in every project. A team's own project also
 * checks its records, and with a package file that two members approved this very file.
 */
export async function gate(file) {
  const project = existsSync(PROJECT_FILE) ? readProject() : null;
  if (file && !project) throw new Error(`No ${PROJECT_FILE} here, so no team can approve a file`);
  const dependencies = readLockfiles();
  const [packages, { signers }] = await Promise.all([
    readPackages(dependencies),
    project ? readSigners(project.team) : { signers: [] },
  ]);
  const releases = new Map(
    packages.flatMap((pkg) => pkg.releases.map((r) => [`${pkg.name}@${r.version}`, r])),
  );
  const members = signers.map(({ address }) => address);
  const accepted = acceptedExceptions(project?.exceptions ?? [], members);
  const registered = await judgeRegistered(project?.registry ?? DEFAULT_REGISTRY, dependencies, packages);
  const reasons = [
    ...judgeDependencies(dependencies, {
      releases,
      accepted,
      vouched: registered.vouched,
      now: Date.now(),
    }),
    ...registered.reasons,
    ...(project ? await judgeRecords(project) : []),
    ...(file ? [await judgeRelease(project, file)].flat() : []),
  ];
  if (reasons.length) {
    print(`STOP  ${reasons.length} reason(s) not to release`, ...reasons.map((r) => `  ${r}`));
    process.exitCode = 1;
    return;
  }
  print(`OK  ${dependencies.length} dependencies checked`);
  if (registered.approved.length) print(...registered.approved.map((line) => `OK  ${line}`));
  if (file) print(`OK  ${file} is approved`);
  else if (project) {
    print("No package file named, so no approval was checked. Before a release: fusebell gate <tgz>");
  }
}

/**
 * Judges the dependencies whose team registered them. The team's guard release on npm names its
 * account, so nobody has to configure it.
 */
export async function judgeRegistered(registry, dependencies, packages) {
  const guarded = packages.flatMap((pkg) => {
    // Removed versions count too: a thief must not be able to take the team's guard away.
    const owners = pkg.allVersions.map(guardOwner).filter(Boolean);
    return owners.length ? [{ pkg, owners }] : [];
  });
  const judged = { reasons: [], approved: [], vouched: new Set() };
  if (!guarded.length) return judged;
  const { approvalLag } = await readRegistryConfig(server, registry);
  await Promise.all(
    guarded.map(async ({ pkg, owners }) => {
      const { name } = pkg;
      // Whoever takes a package over could add an account of their own.
      if (owners.length > 1) {
        judged.reasons.push(`${name}: ${owners.length} Stellar accounts claim this package`);
        return;
      }
      const [owner] = owners;
      const record = await readRecord(server, registry, { name, owner });
      // Without a record of its own package, a guard release says nothing.
      if (!record || record.window !== null) return;
      // A guard's `panic` names no version, so an open incident is about all of them.
      if (record.open) {
        judged.reasons.push(`${name} has an open incident on Stellar`);
        return;
      }
      const installed = dependencies.filter((dependency) => dependency.name === name);
      const versions = [...new Set(installed.map(({ version }) => version))];
      const states = await readReleases(server, registry, { name, owner }, versions);
      const facts = { pkg, owner, record, approvalLag, now: Date.now() };
      for (const version of versions) {
        const { reason, approval, vouched } = judgeApproval(version, states.get(version), facts);
        if (reason) judged.reasons.push(reason);
        if (approval) judged.approved.push(approval);
        if (vouched) judged.vouched.add(`${name}@${version}`);
      }
    }),
  );
  return judged;
}

/** What a registered team said about one release of its package. */
export function judgeApproval(version, { approval, closed }, facts) {
  const { pkg, owner, record, approvalLag, now } = facts;
  const id = `${pkg.name}@${version}`;
  if (closed) return { reason: `${id} was reported on Stellar` };
  if (record.inBaseline(version)) return { approval: `${id} is older than its team's record` };
  const release = pkg.releases.find((candidate) => candidate.version === version);
  const inTime =
    release?.publishedAt &&
    approval?.integrity === release.integrity &&
    (approval.at + approvalLag) * 1_000 <= release.publishedAt.getTime();
  if (!inTime) return { reason: `${id}: its team did not approve this file on Stellar in time` };
  // A thief could register a package as well, so a new account speeds nothing up.
  const since = Date.parse(pkg.publishedAt.get(guardVersion(owner)) ?? "");
  const vouched = now - since >= MIN_AGE_HOURS * 3_600_000;
  return { approval: `${id} was approved by ${owner}`, vouched };
}

async function judgeRecords({ registry, team, packages }) {
  const states = await Promise.all(
    packages.map(async ({ name }) => {
      const record = await readRecord(server, registry, { name, owner: team });
      if (!record) return `${name} has no record on Stellar`;
      if (record.open) return `${name} has an open incident`;
      return record.pending ? `${name} has an open claim` : [];
    }),
  );
  return states.flat();
}

/** A release of our own package needs an approval of this file that already counts. */
async function judgeRelease({ registry, team, packages }, file) {
  const { name, version } = JSON.parse(readTarball(file).get("package.json"));
  const id = `${name}@${version}`;
  if (!packages.some((p) => p.rule === "own" && p.name === name)) return `${id} is not ours`;
  const [{ approvalLag }, states] = await Promise.all([
    readRegistryConfig(server, registry),
    readReleases(server, registry, { name, owner: team }, [version]),
  ]);
  const { approval, closed } = states.get(version);
  if (closed) return `${id} was reported or used before`;
  if (!approval) return `${id} is not approved`;
  if (approval.integrity !== integrityOf(file)) return `${id}: another file was approved`;
  const wait = Math.ceil(approval.at + approvalLag - Date.now() / 1_000);
  return wait > 0 ? `${id}: the approval counts in ${wait} seconds` : [];
}

/** The one file an exception is about. Bundled copies have no digest and follow it. */
export function findToAccept(dependencies, id) {
  const matches = dependencies.filter(
    ({ name, version, bundled }) => `${name}@${version}` === id && !bundled,
  );
  if (matches.length > 1) throw new Error(`The lock file holds different copies of ${id}`);
  if (!matches[0]?.integrity) {
    throw new Error(`${id} is not in the lock file, or has no integrity`);
  }
  return matches[0];
}

/** Adds the caller's signature to an exception for one exact file. */
export async function accept(id) {
  const project = readProject();
  const found = findToAccept(readLockfiles(), id);
  const key = loadKey();
  const { signers } = await readSigners(project.team);
  if (!signers.some(({ address }) => address === key.publicKey())) {
    throw new Error("Only a team member can accept a release");
  }
  const release = `${id}:${found.integrity}`;
  let entry = project.exceptions.find((exception) => exception.release === release);
  if (!entry) project.exceptions.push((entry = { release, signatures: {} }));
  entry.signatures[key.publicKey()] = toBase64(key.sign(exceptionMessage(release)));
  writeProject(project);
  print(`${Object.keys(entry.signatures).length} of ${EXCEPTION_APPROVALS} members accept ${id}`);
}
