import { fromBase64 } from "./bytes.js";
import { publicKeyPoint, toRawSignature } from "./signature.js";

/** Reads npm's public metadata. Package files are never downloaded. */

export const NPM_REGISTRY = "https://registry.npmjs.org";

export interface NpmKey {
  id: string;
  /** Null if this version of Fusebell does not know the key's type. */
  point: Uint8Array<ArrayBuffer> | null;
  /** Set once npm has retired the key. */
  expires: Date | null;
}

export interface NpmSignature {
  keyId: string;
  /** `r || s` with a low `s`, ready for the registry contract. */
  raw: Uint8Array<ArrayBuffer>;
}

export interface Release {
  name: string;
  version: string;
  /** Absent on very old releases, which predate SHA-512 digests. */
  integrity: string | null;
  /** SHA-1 of the same file, in hexadecimal. */
  shasum?: string | null;
  signatures: NpmSignature[];
  publishedAt: Date | null;
  publisher: string | null;
  /** Whether npm advertises an attestation, which includes its signed publish record. */
  hasPublishRecord: boolean;
}

export interface Package {
  name: string;
  /** npm accounts that can publish. */
  maintainers: string[];
  /** Releases npm still lists, oldest first. */
  releases: Release[];
  /** Tags such as `latest`. */
  tags: Record<string, string>;
  /**
   * Every version number npm shows, for a baseline. Includes removed releases and the
   * `0.0.0-stage` release npm itself creates for a new package.
   */
  allVersions: string[];
  /** Publication time of every version, including removed ones. */
  publishedAt: Map<string, string>;
  etag: string | null;
}

export class NpmError extends Error {
  constructor(readonly status: number) {
    super(`npm registry answered ${status}`);
    this.name = "NpmError";
  }
}

export interface NpmOptions {
  fetch?: typeof fetch;
  registry?: string;
  signal?: AbortSignal;
}

interface VersionDocument {
  name: string;
  version: string;
  dist?: {
    integrity?: string;
    shasum?: string;
    signatures?: { keyid: string; sig: string }[];
    attestations?: object;
  };
  _npmUser?: { name?: string };
}

interface PackageDocument {
  name: string;
  maintainers?: { name: string }[];
  "dist-tags"?: Record<string, string>;
  time?: Record<string, string>;
  versions?: Record<string, VersionDocument>;
}

/** `@scope/name` is one path segment, so its slash is escaped. */
export function encodeName(name: string): string {
  return name.replace("/", "%2f");
}

/** Sends a GET request. Returns null when the server answers with one of `emptyOn`. */
export async function requestNpm(
  path: string,
  options: NpmOptions & { headers?: Record<string, string>; emptyOn?: number[] } = {},
): Promise<Response | null> {
  const { fetch: send = fetch, registry = NPM_REGISTRY, headers, signal, emptyOn } = options;
  const response = await send(`${registry}/${path}`, {
    ...(headers && { headers }),
    ...(signal && { signal }),
  });
  if (emptyOn?.includes(response.status)) return null;
  if (!response.ok) throw new NpmError(response.status);
  return response;
}

export async function getNpmKeys(options?: NpmOptions): Promise<NpmKey[]> {
  const response = await requestNpm("-/npm/v1/keys", options);
  const { keys } = (await response!.json()) as {
    keys: { keyid: string; key: string; expires: string | null }[];
  };
  return keys.map(({ keyid, key, expires }) => ({
    id: keyid,
    point: parseKey(key),
    expires: toDate(expires),
  }));
}

/**
 * Reads a package with all its releases. Returns null if nothing changed since `etag`.
 *
 * npm's cache may be five minutes old. `fresh` goes around it, as the npm CLI does before it
 * publishes. npm sends no etag with a fresh answer.
 */
export async function getPackage(
  name: string,
  options: NpmOptions & { etag?: string; fresh?: boolean } = {},
): Promise<Package | null> {
  const { etag, fresh, ...rest } = options;
  const response = await requestNpm(encodeName(name) + (fresh ? "?write=true" : ""), {
    ...rest,
    ...(etag && { headers: { "if-none-match": etag }, emptyOn: [304] }),
  });
  if (!response) return null;

  const document = (await response.json()) as PackageDocument;
  const time = document.time ?? {};
  const releases = Object.values(document.versions ?? {}).map((version) =>
    toRelease(version, time[version.version]),
  );
  releases.sort((a, b) => (a.publishedAt?.getTime() ?? 0) - (b.publishedAt?.getTime() ?? 0));
  const notVersions = new Set(["created", "modified", "unpublished"]);
  const listed = releases.map((release) => release.version);
  const publishedAt = new Map(Object.entries(time).filter(([key]) => !notVersions.has(key)));
  return {
    name: document.name,
    maintainers: (document.maintainers ?? []).map((maintainer) => maintainer.name),
    releases,
    tags: document["dist-tags"] ?? {},
    allVersions: [...new Set([...listed, ...publishedAt.keys()])],
    publishedAt,
    etag: response.headers.get("etag"),
  };
}

/**
 * Reads a package's tags. Every publication moves a tag, so this answer of about 100 bytes, which
 * npm does not cache, tells whether the full document is worth reading.
 */
export async function getTags(
  name: string,
  options?: NpmOptions,
): Promise<Record<string, string>> {
  const response = await requestNpm(`-/package/${encodeName(name)}/dist-tags`, options);
  return (await response!.json()) as Record<string, string>;
}

/**
 * Reads one release. npm gives no publication time here. Use `getPackage` to measure how long
 * after publication something happened.
 */
export async function getRelease(
  name: string,
  version: string,
  options?: NpmOptions,
): Promise<Release> {
  const path = `${encodeName(name)}/${encodeURIComponent(version)}`;
  const response = await requestNpm(path, options);
  return toRelease((await response!.json()) as VersionDocument);
}

/**
 * Waits until npm serves a release. A new package takes a while: the first version of `fusebell`
 * became visible about 75 seconds after `npm publish`.
 */
export async function waitForRelease(
  name: string,
  version: string,
  options: NpmOptions & {
    timeoutMs?: number;
    intervalMs?: number;
    sleep?: (ms: number) => Promise<unknown>;
  } = {},
): Promise<Release> {
  const {
    timeoutMs = 300_000,
    intervalMs = 5_000,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...request
  } = options;
  for (let waited = 0; ; waited += intervalMs) {
    const pkg = await getPackage(name, { ...request, fresh: true }).catch((error: unknown) => {
      if (error instanceof NpmError && error.status === 404) return null;
      throw error;
    });
    const release = pkg?.releases.find((candidate) => candidate.version === version);
    if (release) return release;
    if (waited >= timeoutMs) {
      throw new Error(`${name}@${version} is still not visible on npm after ${timeoutMs / 1000} s`);
    }
    await sleep(intervalMs);
  }
}

/** A key of a new type must not stop work with the others. */
function parseKey(key: string): NpmKey["point"] {
  try {
    return publicKeyPoint(key);
  } catch {
    return null;
  }
}

function toDate(text: string | null | undefined): Date | null {
  const date = new Date(text ?? NaN);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** One unreadable signature must not hide a package's other releases. */
function parseSignature(signature: { keyid: string; sig: string }): NpmSignature[] {
  try {
    const { keyid, sig } = signature;
    return [{ keyId: keyid, raw: toRawSignature(fromBase64(sig)) }];
  } catch {
    return [];
  }
}

function toRelease(document: VersionDocument, publishedAt?: string): Release {
  const dist = document.dist ?? {};
  return {
    name: document.name,
    version: document.version,
    integrity: dist.integrity ?? null,
    shasum: dist.shasum ?? null,
    signatures: Array.isArray(dist.signatures) ? dist.signatures.flatMap(parseSignature) : [],
    publishedAt: toDate(publishedAt),
    publisher: document._npmUser?.name ?? null,
    hasPublishRecord: dist.attestations !== undefined,
  };
}
