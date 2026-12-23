import type { Package } from "./npm.js";

/** Rule B is offered only where a missing publish record is unusual. */
const MIN_COVERAGE = 0.9;
/** A rate from fewer releases says little. */
const MIN_RELEASES = 10;

export interface Coverage {
  /** Stable releases looked at, newest ones only. */
  releases: number;
  withRecord: number;
  /** Between 0 and 1. */
  rate: number;
  /** Releases the dependency rule would have flagged by mistake. */
  falseAlarms: string[];
  dependencyRuleOffered: boolean;
}

/** Measures how reliably a package's recent stable releases carry npm's publish record. */
export function measureCoverage(pkg: Package, recent = 50): Coverage {
  const stable = pkg.releases.filter((release) => !release.version.includes("-")).slice(-recent);
  const falseAlarms = stable.filter((r) => !r.hasPublishRecord).map((r) => r.version);
  const withRecord = stable.length - falseAlarms.length;
  const rate = stable.length === 0 ? 0 : withRecord / stable.length;
  return {
    releases: stable.length,
    withRecord,
    rate,
    falseAlarms,
    dependencyRuleOffered: stable.length >= MIN_RELEASES && rate >= MIN_COVERAGE,
  };
}
