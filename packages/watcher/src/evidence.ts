import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** npm's signature on one release. It is all a report needs, and npm deletes it with the release. */
export interface Evidence {
  name: string;
  version: string;
  integrity: string;
  /** `r || s`, hex. */
  signature: string;
  /** npm's key that signed it, hex. */
  key: string;
  publishedAt: string | null;
  /** Whether npm listed a publish record, even if it cannot be read later. */
  hasPublishRecord: boolean;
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
      const known = all.findIndex((e) => e.name === evidence.name && e.version === evidence.version);
      if (known === -1) all.push(evidence);
      else all[known] = evidence;
    },
  };
}

/**
 * Keeps every piece of evidence in a file of its own, so it survives a restart and two watchers
 * may share the folder.
 */
export function folderStore(folder: string): EvidenceStore {
  return {
    load: async () => {
      const names = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const files = names.filter((name) => name.endsWith(".json"));
      return Promise.all(
        files.map(async (name) => JSON.parse(await readFile(join(folder, name), "utf8")) as Evidence),
      );
    },
    add: async (evidence) => {
      await mkdir(folder, { recursive: true });
      const id = createHash("sha256").update(`${evidence.name}@${evidence.version}`).digest("hex");
      const path = join(folder, `${id}.json`);
      // Renaming is atomic: nobody ever reads half a file.
      const draft = `${path}.${randomUUID()}`;
      await writeFile(draft, `${JSON.stringify(evidence, null, 2)}\n`);
      await rename(draft, path);
    },
  };
}
