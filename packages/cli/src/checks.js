import {
  approvedInTime,
  getBuild,
  getNpmKeys,
  getPackage,
  readRecord,
  readRegistryConfig,
  readReleases,
  toHex,
} from "#core";
import { server } from "./project.js";
import { getLatestBuild } from "./team.js";

/**
 * What every member sees before they sign. Each of them asks npm and Stellar on their own computer,
 * so one tricked computer is not enough.
 */

const same = (a, b) => toHex(a) === toHex(b);

async function readOwnRecord({ registry, team }, name) {
  const record = await readRecord(server, registry, { name, owner: team });
  if (!record) throw new Error(`${name} has no record on Stellar`);
  return record;
}

/** npm's signing keys that this record does not know yet. */
export async function findNewKeys(project, name) {
  const [{ npmKey }, { extraKeys }, keys] = await Promise.all([
    readRegistryConfig(server, project.registry),
    readOwnRecord(project, name),
    getNpmKeys(),
  ]);
  const known = [npmKey, ...extraKeys.map(({ key }) => key)];
  return keys.filter(
    ({ point, expires }) => point && !expires && !known.some((key) => same(key, point)),
  );
}

/** Whoever holds an added key can report releases, so it has to be one of npm's own. */
export async function checkKey(key) {
  const listed = (await getNpmKeys()).find(({ point }) => point && same(point, key));
  if (!listed) throw new Error("npm does not list this signing key. Not signed");
  if (listed.expires) throw new Error(`npm has retired the key ${listed.id}. Not signed`);
  return [`npm lists this key as ${listed.id}`, "It counts seven days from now."];
}

export async function checkRevocation({ registry, team }, name, version) {
  const [states, { publishedAt }] = await Promise.all([
    readReleases(server, registry, { name, owner: team }, [version]),
    getPackage(name, { fresh: true }),
  ]);
  const id = `${name}@${version}`;
  const { approval } = states.get(version);
  if (!approval) throw new Error(`${id} has no approval to take back`);
  return [
    `${id} was approved with the file ${approval.integrity}`,
    publishedAt.has(version)
      ? `! npm published ${id} already. Without its approval, anyone can report it and lock your accounts`
      : `npm has never published ${id}`,
  ];
}

export async function checkRetirement(project, name) {
  const record = await readOwnRecord(project, name);
  if (record.window === null) {
    throw new Error(`${name} is your own package. Only a rule for a dependency can end`);
  }
  const { releases } = await getPackage(name, { fresh: true });
  const state = await getLatestBuild(releases).then(
    ({ id, build }) =>
      build.repository === record.repository
        ? `npm still shows builds from the repository of this rule, last ${id}`
        : `! ${id} was built by repository ${build.repository}, the rule names ${record.repository}`,
    (error) => `! ${error.message}`,
  );
  return [state, `This ends the rule for ${name} for good. Its open claims end as usual.`];
}

/** Releases that our record calls unauthorised, or cannot judge, and that nobody has reported. */
export async function findUnreported(project, name) {
  const { registry, team } = project;
  const [{ approvalLag }, record, pkg] = await Promise.all([
    readRegistryConfig(server, registry),
    readOwnRecord(project, name),
    getPackage(name, { fresh: true }),
  ]);
  const later = pkg.allVersions.filter((version) => !record.inBaseline(version));
  const states = await readReleases(server, registry, { name, owner: team }, later);
  const found = [];
  for (const version of later) {
    const { violation, sound, approval } = states.get(version);
    const release = pkg.releases.find((candidate) => candidate.version === version);
    if (violation || (sound && (!release || sound === release.integrity))) continue;
    // npm deletes the digest and the build record together with a release.
    if (record.window !== null) {
      const build = release?.hasPublishRecord && (await getBuild(name, version).catch(() => null));
      if (build && build.repository === record.repository) continue;
    } else if (release ? approvedInTime(release, approval, approvalLag) : approval) continue;
    found.push(version);
  }
  return found;
}

export async function checkClear(project, name) {
  const unreported = await findUnreported(project, name);
  if (!unreported.length) return ["Every release on npm is approved, recorded or reported."];
  return [
    `! Nobody has reported ${unreported.map((version) => `${name}@${version}`).join(", ")}`,
    "! Report first with fusebell watch --once. Otherwise accounts unlock before the next incident opens.",
  ];
}
