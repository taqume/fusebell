import type { Package, Release } from "./npm.js";

/** Rule B is offered only where a missing publish record is unusual. */
const MIN_RATE = 0.9;
/** A rate from fewer releases says little. */
const MIN_RELEASES = 10;
/** Recent habits matter more than old ones. */
const RECENT_RELEASES = 50;

export interface Coverage {
  stable: number;
  recorded: number;
  /** The first stable release with npm's publish record. */
  firstRecorded: string | null;
  /** Later stable releases without one. */
  gaps: string[];
}

export interface DependencyRule {
  /** Releases measured: recent stable ones, from the first publish record on. */
  releases: number;
  /** Those the rule would have flagged by mistake. */
  falseAlarms: string[];
  /** Share with a publish record, between 0 and 1. */
  rate: number;
  offered: boolean;
}

const stableReleases = (pkg: Package) =>
  pkg.releases.filter((release) => !release.version.includes("-"));

const sinceFirstRecord = (stable: Release[]) => {
  const first = stable.findIndex((release) => release.hasPublishRecord);
  return first === -1 ? [] : stable.slice(first);
};

const withoutRecord = (releases: Release[]) =>
  releases.filter((release) => !release.hasPublishRecord).map((release) => release.version);

/** Counts stable releases that carry npm's publish record. */
export function measureCoverage(pkg: Package): Coverage {
  const stable = stableReleases(pkg);
  const since = sinceFirstRecord(stable);
  return {
    stable: stable.length,
    recorded: stable.filter((release) => release.hasPublishRecord).length,
    firstRecorded: since[0]?.version ?? null,
    gaps: withoutRecord(since),
  };
}

/** Decides whether "every release has a publish record" is a fair rule for this package. */
export function assessDependencyRule(pkg: Package): DependencyRule {
  const recent = sinceFirstRecord(stableReleases(pkg)).slice(-RECENT_RELEASES);
  const falseAlarms = withoutRecord(recent);
  const rate = recent.length === 0 ? 0 : 1 - falseAlarms.length / recent.length;
  return {
    releases: recent.length,
    falseAlarms,
    rate,
    offered: recent.length >= MIN_RELEASES && rate >= MIN_RATE,
  };
}
