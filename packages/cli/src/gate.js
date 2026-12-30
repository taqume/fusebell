import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  MIN_AGE_HOURS,
  fromBase64,
  judgeDependencies,
  judgeRegistered,
  readLockfile,
  readPackages,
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

const EXCEPTION_APPROVALS = 2;
/**
 * npm 11 and older install from the first one if it exists, npm 12 knows the second one only. The
 * version that installs may be another than here, so both have to pass.
 */
export const LOCK_FILES = ["npm-shrinkwrap.json", "package-lock.json"];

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

/** A reason to stop, in words. */
export function describeReason({ kind, id, hours, accounts }) {
  switch (kind) {
    case "outside":
      return `${id} does not come from npm's registry`;
    case "missing":
      return `${id} is not on npm`;
    case "different":
      return `${id}: the lock file does not name the file npm lists`;
    case "young":
      return `${id} is ${hours} hours old, ${MIN_AGE_HOURS} are required`;
    case "contested":
      return `${id}: ${accounts} Stellar accounts claim this package`;
    case "open":
      return `${id} has an open incident on Stellar`;
    case "reported":
      return `${id} was reported on Stellar`;
    case "unapproved":
      return `${id}: its team did not approve this file on Stellar in time`;
  }
}

const describeApproval = ({ id, owner }) =>
  owner ? `${id} was approved by ${owner}` : `${id} is older than its team's record`;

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

/**
 * Exits with 1 if a dependency should wait. Works in every project. A team's own project also
 * checks its records, and with a package file that two members approved this very file.
 */
export async function gate(file) {
  const project = existsSync(PROJECT_FILE) ? readProject() : null;
  if (file && !project) throw new Error(`No ${PROJECT_FILE} here, so no team can approve a file`);
  const dependencies = readLockfiles();
  const packages = [];
  const onNpm = dependencies.filter(({ outside }) => !outside).map(({ name }) => name);
  const [, { signers }] = await Promise.all([
    readPackages(onNpm, (_, pkg) => pkg && packages.push(pkg)),
    project ? readSigners(project.team) : { signers: [] },
  ]);
  const releases = new Map(
    packages.flatMap((pkg) => pkg.releases.map((r) => [`${pkg.name}@${r.version}`, r])),
  );
  const members = signers.map(({ address }) => address);
  const accepted = acceptedExceptions(project?.exceptions ?? [], members);
  const registry = project?.registry ?? DEFAULT_REGISTRY;
  const registered = await judgeRegistered(server, registry, dependencies, packages);
  const reasons = [
    ...judgeDependencies(dependencies, {
      releases,
      accepted,
      vouched: registered.vouched,
      now: Date.now(),
    }).map(describeReason),
    ...registered.reasons.map(describeReason),
    ...(project ? await judgeRecords(project) : []),
    ...(file ? [await judgeRelease(project, file)].flat() : []),
  ];
  if (reasons.length) {
    print(`STOP  ${reasons.length} reason(s) not to release`, ...reasons.map((r) => `  ${r}`));
    process.exitCode = 1;
    return;
  }
  print(`OK  ${dependencies.length} dependencies checked`);
  if (registered.approved.length) {
    print(...registered.approved.map((approval) => `OK  ${describeApproval(approval)}`));
  }
  if (file) print(`OK  ${file} is approved`);
  else if (project) {
    print("No package file named, so no approval was checked. Before a release: fusebell gate <tgz>");
  }
}

export async function judgeRecords({ registry, team, packages }) {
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
export async function judgeRelease({ registry, team, packages }, file) {
  const { name, version } = JSON.parse(readTarball(file).get("package.json"));
  const id = `${name}@${version}`;
  if (!packages.some((p) => p.rule === "own" && p.name === name)) return `${id} is not ours`;
  const [{ approvalLag }, states] = await Promise.all([
    readRegistryConfig(server, registry),
    readReleases(server, registry, { name, owner: team }, [version]),
  ]);
  const { approval, violation, sound } = states.get(version);
  if (violation || sound) return `${id} was reported or used before`;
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
