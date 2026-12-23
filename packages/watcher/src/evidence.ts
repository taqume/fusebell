import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** npm's signature on one release. It is all a report needs, and npm deletes it with the release. */
export interface Evidence {
  name: string;
  version: string;
  integrity: string;
  /** `r || s`, hex. */
  signature: string;
  /** Position of npm's key in the registry: 0 for the built-in one. */
  keyIndex: number;
  publishedAt: string | null;
  seenAt: string;
}

export interface EvidenceStore {
  load(): Promise<Evidence[]>;
  add(evidence: Evidence): Promise<void>;
}

/** Remembers evidence for as long as the process lives. */
export function memoryStore(): EvidenceStore {
  const all: Evidence[] = [];
  return {
    load: async () => [...all],
    add: async (evidence) => {
      all.push(evidence);
    },
  };
}

/** Keeps evidence in a JSON file, so it survives a restart. */
export function fileStore(path: string): EvidenceStore {
  const load = async (): Promise<Evidence[]> => {
    try {
      return JSON.parse(await readFile(path, "utf8")) as Evidence[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  };
  return {
    load,
    add: async (evidence) => {
      const all = [...(await load()), evidence];
      await mkdir(dirname(path), { recursive: true });
      // A crash while writing must not destroy earlier evidence.
      await writeFile(`${path}.new`, `${JSON.stringify(all, null, 2)}\n`);
      await rename(`${path}.new`, path);
    },
  };
}
