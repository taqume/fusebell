import type { Server } from "@stellar/stellar-sdk/rpc";
import { guardOwner } from "./evidence.js";
import { sha1Integrity, type Dependency } from "./lockfile.js";
import { NpmError, getPackage, type NpmOptions, type Package, type Release } from "./npm.js";
import { readRecord, readRegistryConfig, readReleases } from "./registry-state.js";
import type { RecordState, ReleaseState } from "./registry-state.js";

/** The rules of `fusebell gate`. The site's project scan uses the same ones. */

/** Most poisoned releases are found and removed within three days. */
export const MIN_AGE_HOURS = 72;
/** A team's approval replaces these hours only once its link to the package is this old. */
export const MIN_GUARD_DAYS = 30;
const REQUESTS_AT_ONCE = 16;

export type Reason =
  | { kind: "outside" | "missing" | "different" | "reported" | "unapproved"; id: string }
  | { kind: "young"; id: string; hours: number }
  | { kind: "open"; id: string }
  | { kind: "contested"; id: string; accounts: number }
  | { kind: "unreadable" | "other-account"; id: string; account: string };

/** Asks npm for each package, null if it knows none. Without `onFailure`, the first failure ends it. */
export async function readPackages(
  names: Iterable<string>,
  onAnswer: (name: string, pkg: Package | null) => void,
  { onFailure, ...options }: NpmOptions & { onFailure?: (name: string, error: unknown) => void } = {},
): Promise<void> {
  const waiting = [...new Set(names)].reverse();
  const next = async () => {
    for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
      try {
        onAnswer(name, await getPackage(name, options));
      } catch (error) {
        if (error instanceof NpmError && error.status === 404) onAnswer(name, null);
        else if (onFailure) onFailure(name, error);
        else throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, next));
}

/**
 * Reasons to wait, or an empty list. `releases` maps `name@version` to what npm lists. A release in
 * `vouched` need not be old, and one in `accepted` was let through by the project's own team.
 */
export function judgeDependencies(
  dependencies: Dependency[],
  facts: {
    releases: Map<string, Release>;
    accepted?: Set<string>;
    vouched?: Set<string>;
    now: number;
  },
): Reason[] {
  const { releases, accepted = new Set(), vouched = new Set(), now } = facts;
  const reasons: Reason[] = [];
  for (const { name, version, integrity, outside, bundled, ownChecksum } of dependencies) {
    const id = `${name}@${version}`;
    if (accepted.has(`${id}:${integrity}`)) continue;
    if (outside) {
      reasons.push({ kind: "outside", id });
      continue;
    }
    const release = releases.get(id);
    if (!release) {
      reasons.push({ kind: "missing", id });
      continue;
    }
    const comparable = !bundled && !ownChecksum;
    // The members who accepted npm's file accepted this version, wherever it lies.
    if (!comparable && accepted.has(`${id}:${release.integrity}`)) continue;
    if (comparable && !namesFile(integrity, release)) {
      reasons.push({ kind: "different", id });
      continue;
    }
    const hours = release.publishedAt ? (now - release.publishedAt.getTime()) / 3_600_000 : 0;
    if (hours < MIN_AGE_HOURS && !vouched.has(id)) {
      reasons.push({ kind: "young", id, hours: Math.floor(hours) });
    }
  }
  return reasons;
}

/** Older lock files know a release only by its SHA-1, which npm lists too. */
const namesFile = (integrity: string | null, release: Release) =>
  integrity !== null &&
  (integrity === release.integrity ||
    (release.shasum != null && integrity === sha1Integrity(release.shasum)));

export interface Approval {
  id: string;
  /** The team's account, or null for a release that is older than its record. */
  owner: string | null;
}

export interface Registered {
  reasons: Reason[];
  approved: Approval[];
  /** Releases that need not be 72 hours old, as `name@version`. */
  vouched: Set<string>;
}

/** Whether a team linked this package to its Stellar account, now or before npm removed a version. */
export const isGuarded = (pkg: Package) => pkg.allVersions.some((version) => guardOwner(version));

/** An account that npm links to a package, in the order in which they appeared. */
interface Guard {
  owner: string;
  version: string;
  /** When npm listed it, in milliseconds. NaN if npm does not say. */
  since: number;
}

function readGuards(pkg: Package): Guard[] {
  // Removed versions count too: a thief must not be able to take the team's guard away.
  const guards = pkg.allVersions.flatMap((version) => {
    const owner = guardOwner(version);
    return owner ? [{ owner, version, since: Date.parse(pkg.publishedAt.get(version) ?? "") }] : [];
  });
  return guards.sort((a, b) => a.since - b.since);
}

/**
 * Judges the dependencies whose team registered them. The team's guard release on npm names its
 * account, so nobody has to configure it. `accounts` holds those that the project noted itself, by
 * package name.
 */
export async function judgeRegistered(
  server: Server,
  registry: string,
  dependencies: Pick<Dependency, "name" | "version">[],
  packages: Package[],
  accounts: Record<string, string> = {},
): Promise<Registered> {
  const guarded = packages.flatMap((pkg) => {
    const [first, ...later] = readGuards(pkg);
    return first ? [{ pkg, first, later }] : [];
  });
  const judged: Registered = { reasons: [], approved: [], vouched: new Set() };
  if (!guarded.length) return judged;
  const { approvalLag } = await readRegistryConfig(server, registry);
  await Promise.all(
    guarded.map(async ({ pkg, first, later }) => {
      const { name } = pkg;
      const { owner } = first;
      const record = await readRecord(server, registry, { name, owner });
      // Whoever takes a package over could add an account of their own. It stops counting once the
      // first team has proven that release to be foreign.
      const known = record?.window === null && [first, ...later].every(({ since }) => since);
      const names = later.map(({ version }) => version);
      const foreign = known && (await readReleases(server, registry, { name, owner }, names));
      const rivals = names.filter((version) => !(foreign && foreign.get(version)!.violation));
      if (rivals.length) {
        judged.reasons.push({ kind: "contested", id: name, accounts: rivals.length + 1 });
        return;
      }
      const noted = Object.hasOwn(accounts, name) ? accounts[name] : undefined;
      if (noted && noted !== owner) {
        judged.reasons.push({ kind: "other-account", id: name, account: owner });
        return;
      }
      if (!record || record.window !== null) {
        judged.reasons.push({ kind: "unreadable", id: name, account: owner });
        return;
      }
      // A guard's `panic` names no version, so an open incident is about all of them.
      if (record.open) {
        judged.reasons.push({ kind: "open", id: name });
        return;
      }
      const installed = dependencies.filter((dependency) => dependency.name === name);
      const versions = [...new Set(installed.map(({ version }) => version))];
      const states = await readReleases(server, registry, { name, owner }, versions);
      // A thief could register a package as well, so a new account speeds nothing up.
      const trusted = noted === owner || Date.now() - first.since >= MIN_GUARD_DAYS * 86_400_000;
      const facts = { pkg, owner, record, approvalLag };
      for (const version of versions) {
        const { reason, approval } = judgeApproval(version, states.get(version)!, facts);
        if (reason) judged.reasons.push(reason);
        if (approval) judged.approved.push(approval);
        if (approval?.owner && trusted) judged.vouched.add(`${name}@${version}`);
      }
    }),
  );
  return judged;
}

/** What a registered team said about one release of its package. */
function judgeApproval(
  version: string,
  { approval, violation }: ReleaseState,
  facts: { pkg: Package; owner: string; record: RecordState; approvalLag: number },
): { reason?: Reason; approval?: Approval } {
  const { pkg, owner, record, approvalLag } = facts;
  const id = `${pkg.name}@${version}`;
  if (violation) return { reason: { kind: "reported", id } };
  if (record.inBaseline(version)) return { approval: { id, owner: null } };
  const release = pkg.releases.find((candidate) => candidate.version === version);
  if (!approvedInTime(release, approval, approvalLag)) return { reason: { kind: "unapproved", id } };
  return { approval: { id, owner } };
}

/** An approval counts for this very file, and only if it was old enough when npm listed it. */
export function approvedInTime(
  release: Release | undefined,
  approval: ReleaseState["approval"],
  approvalLag: number,
): boolean {
  return Boolean(
    release?.publishedAt &&
      approval?.integrity === release.integrity &&
      (approval.at + approvalLag) * 1_000 <= release.publishedAt.getTime(),
  );
}
