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

interface Entry {
  version?: string;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
}

const ALIAS = /^npm:(@?[^@]+)@(.+)$/;

/** The text is a lock file of npm 7 or later. It comes from a visitor. */
export function findPastHijacks(lockfile: string, known: readonly PastHijack[]): PastMatch[] {
  const { packages } = JSON.parse(lockfile) as { packages: Record<string, Entry> };
  const locked = new Map<PastHijack, Set<string>>();
  for (const [path, entry] of Object.entries(packages)) {
    const { dependencies, devDependencies, optionalDependencies } = entry;
    for (const list of [dependencies, devDependencies, optionalDependencies]) {
      for (const [folder, wanted] of Object.entries(list ?? {})) {
        const [, alias, aliased] = ALIAS.exec(String(wanted)) ?? [];
        const name = alias ?? folder;
        for (const hijack of known) {
          if (hijack.name !== name) continue;
          // npm reads ranges in this loose way too.
          if (!satisfies(hijack.version, aliased ?? String(wanted), true)) continue;
          const version = findInstalled(packages, path, folder);
          if (version) locked.set(hijack, (locked.get(hijack) ?? new Set()).add(version));
        }
      }
    }
  }
  return known.flatMap((hijack) => {
    const versions = locked.get(hijack);
    return versions ? [{ ...hijack, locked: [...versions].sort() }] : [];
  });
}

/** The version that Node finds from this folder: in its own node_modules, or in one further up. */
function findInstalled(packages: Record<string, Entry>, from: string, name: string): string | undefined {
  const folders = from ? from.split("/") : [];
  for (; ; folders.pop()) {
    const found = packages[[...folders, "node_modules", name].join("/")];
    if (found) return found.version;
    if (!folders.length) return undefined;
  }
}
