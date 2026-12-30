import type { Request } from "@fusebell/core";
import satisfies from "semver/functions/satisfies.js";

/** Looks for known hijacked releases that a project's version ranges accept. */

export interface PastHijack {
  name: string;
  version: string;
  /** The day npm listed it, such as 2025-09-08. */
  published: string;
}

export interface PastMatch extends PastHijack {
  /** What the lock file has where the hijacked version would fit. */
  locked: string[];
}

/** `requests` is what the lock file's packages ask for. It comes from a visitor. */
export function findPastHijacks(requests: readonly Request[], known: readonly PastHijack[]): PastMatch[] {
  const locked = new Map<PastHijack, Set<string>>();
  for (const { name, range, locked: version } of requests) {
    for (const hijack of known) {
      // npm reads ranges in this loose way too.
      if (hijack.name !== name || !satisfies(hijack.version, range, true)) continue;
      locked.set(hijack, (locked.get(hijack) ?? new Set()).add(version));
    }
  }
  return known.flatMap((hijack) => {
    const versions = locked.get(hijack);
    return versions ? [{ ...hijack, locked: [...versions].sort() }] : [];
  });
}
