import type { Server } from "@stellar/stellar-sdk/rpc";
import { guardOwner, guardVersion } from "./evidence.js";
import { NpmError, getPackage, type NpmOptions, type Package, type Release } from "./npm.js";
import { readRecord, readRegistryConfig, readReleases } from "./registry-state.js";
import type { RecordState, ReleaseState } from "./registry-state.js";

/** The rules of `fusebell gate`. The site's project scan uses the same ones. */

/** Most poisoned releases are found and removed within three days. */
export const MIN_AGE_HOURS = 72;
const REQUESTS_AT_ONCE = 16;

export interface Dependency {
  name: string;
  version: string;
  integrity: string | null;
  /** It comes from another place than npm's registry. */
  outside: boolean;
  /** It lies inside its parent's file, so it has no address and digest of its own. */
  bundled: boolean;
}

export type Reason =
  | { kind: "outside" | "missing" | "different" | "reported" | "unapproved"; id: string }
  | { kind: "young"; id: string; hours: number }
  | { kind: "open"; id: string }
  | { kind: "contested"; id: string; accounts: number };

interface LockEntry {
  name?: string;
  version: string;
  integrity?: string;
  resolved?: string;
  link?: boolean;
  inBundle?: boolean;
}

/** Every package in the lock file, including indirect ones. */
export function readLockfile(text: string): Dependency[] {
  const { packages } = JSON.parse(text) as { packages?: Record<string, LockEntry> };
  if (!packages) throw new Error("The lock file is too old. Run npm install with npm 7 or later");
  const found = new Map<string, Dependency>();
  for (const [path, entry] of Object.entries(packages)) {
    // The project itself, workspaces and links to them come from this repository.
    if (!path.includes("node_modules/") || entry.link) continue;
    const name = entry.name ?? path.slice(path.lastIndexOf("node_modules/") + 13);
    const { version, integrity, resolved } = entry;
    const bundled = Boolean(entry.inBundle) && !resolved;
    const outside = !resolved?.startsWith("https://registry.npmjs.org/") && !bundled;
    // One version may appear several times. Copies that differ are all judged.
    const dependency = { name, version, integrity: integrity ?? null, outside, bundled };
    found.set(JSON.stringify(dependency), dependency);
  }
  return [...found.values()];
}

/** The packages a project names itself, in its own package.json or in one of its workspaces. */
export function readDirectNames(text: string): Set<string> {
  const { packages } = JSON.parse(text) as { packages: Record<string, Record<string, object>> };
  const own = Object.entries(packages).filter(([path]) => !path.includes("node_modules/"));
  const lists = own.flatMap(([, entry]) => [
    entry.dependencies,
    entry.devDependencies,
    entry.optionalDependencies,
  ]);
  return new Set(lists.flatMap((list) => Object.keys(list ?? {})));
}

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
  for (const { name, version, integrity, outside, bundled } of dependencies) {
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
    // The members who accepted npm's file accepted this version, wherever it lies.
    if (bundled && accepted.has(`${id}:${release.integrity}`)) continue;
    if (!bundled && (!integrity || integrity !== release.integrity)) {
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

/**
 * Judges the dependencies whose team registered them. The team's guard release on npm names its
 * account, so nobody has to configure it.
 */
export async function judgeRegistered(
  server: Server,
  registry: string,
  dependencies: Pick<Dependency, "name" | "version">[],
  packages: Package[],
): Promise<Registered> {
  const guarded = packages.flatMap((pkg) => {
    // Removed versions count too: a thief must not be able to take the team's guard away.
    const owners = pkg.allVersions.map(guardOwner).filter((owner) => owner !== null);
    return owners.length ? [{ pkg, owners }] : [];
  });
  const judged: Registered = { reasons: [], approved: [], vouched: new Set() };
  if (!guarded.length) return judged;
  const { approvalLag } = await readRegistryConfig(server, registry);
  await Promise.all(
    guarded.map(async ({ pkg, owners }) => {
      const { name } = pkg;
      // Whoever takes a package over could add an account of their own.
      if (owners.length > 1) {
        judged.reasons.push({ kind: "contested", id: name, accounts: owners.length });
        return;
      }
      const owner = owners[0]!;
      const record = await readRecord(server, registry, { name, owner });
      // Without a record of its own package, a guard release says nothing.
      if (!record || record.window !== null) return;
      // A guard's `panic` names no version, so an open incident is about all of them.
      if (record.open) {
        judged.reasons.push({ kind: "open", id: name });
        return;
      }
      const installed = dependencies.filter((dependency) => dependency.name === name);
      const versions = [...new Set(installed.map(({ version }) => version))];
      const states = await readReleases(server, registry, { name, owner }, versions);
      const facts = { pkg, owner, record, approvalLag, now: Date.now() };
      for (const version of versions) {
        const { reason, approval, vouched } = judgeApproval(version, states.get(version)!, facts);
        if (reason) judged.reasons.push(reason);
        if (approval) judged.approved.push(approval);
        if (vouched) judged.vouched.add(`${name}@${version}`);
      }
    }),
  );
  return judged;
}

/** What a registered team said about one release of its package. */
function judgeApproval(
  version: string,
  { approval, violation }: ReleaseState,
  facts: { pkg: Package; owner: string; record: RecordState; approvalLag: number; now: number },
): { reason?: Reason; approval?: Approval; vouched?: boolean } {
  const { pkg, owner, record, approvalLag, now } = facts;
  const id = `${pkg.name}@${version}`;
  if (violation) return { reason: { kind: "reported", id } };
  if (record.inBaseline(version)) return { approval: { id, owner: null } };
  const release = pkg.releases.find((candidate) => candidate.version === version);
  const inTime =
    release?.publishedAt &&
    approval?.integrity === release.integrity &&
    (approval.at + approvalLag) * 1_000 <= release.publishedAt.getTime();
  if (!inTime) return { reason: { kind: "unapproved", id } };
  // A thief could register a package as well, so a new account speeds nothing up.
  const since = Date.parse(pkg.publishedAt.get(guardVersion(owner)) ?? "");
  const vouched = now - since >= MIN_AGE_HOURS * 3_600_000;
  return { approval: { id, owner }, vouched };
}
