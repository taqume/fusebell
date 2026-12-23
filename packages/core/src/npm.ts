import { fromBase64 } from "./bytes.js";
import { publicKeyPoint, toRawSignature } from "./signature.js";

/** Reads npm's public metadata. Package files are never downloaded. */

export const NPM_REGISTRY = "https://registry.npmjs.org";

export interface NpmKey {
  id: string;
  point: Uint8Array<ArrayBuffer>;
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
  /** Every version number ever used, including removed releases. */
  allVersions: string[];
  etag: string | null;
}

export class NpmError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`npm answered ${status} for ${path}`);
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
  dist: {
    integrity?: string;
    signatures?: { keyid: string; sig: string }[];
    attestations?: object;
  };
  _npmUser?: { name?: string };
}

interface PackageDocument {
  name: string;
  maintainers?: { name: string }[];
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
  if (!response.ok) throw new NpmError(response.status, path);
  return response;
}

export async function getNpmKeys(options?: NpmOptions): Promise<NpmKey[]> {
  const response = await requestNpm("-/npm/v1/keys", options);
  const { keys } = (await response!.json()) as {
    keys: { keyid: string; key: string; expires: string | null }[];
  };
  return keys.map(({ keyid, key, expires }) => ({
    id: keyid,
    point: publicKeyPoint(key),
    expires: expires ? new Date(expires) : null,
  }));
}

/**
 * Reads a package with all its releases. Returns null if nothing changed since `etag`.
 */
export async function getPackage(
  name: string,
  options: NpmOptions & { etag?: string } = {},
): Promise<Package | null> {
  const { etag, ...rest } = options;
  const response = await requestNpm(encodeName(name), {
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
  const seen = Object.keys(time).filter((key) => !notVersions.has(key));
  return {
    name: document.name,
    maintainers: (document.maintainers ?? []).map((maintainer) => maintainer.name),
    releases,
    allVersions: [...new Set([...listed, ...seen])],
    etag: response.headers.get("etag"),
  };
}

/** Reads one release. npm gives no publication time here; `getPackage` does. */
export async function getRelease(
  name: string,
  version: string,
  options?: NpmOptions,
): Promise<Release> {
  const path = `${encodeName(name)}/${encodeURIComponent(version)}`;
  const response = await requestNpm(path, options);
  return toRelease((await response!.json()) as VersionDocument);
}

function toRelease(document: VersionDocument, publishedAt?: string): Release {
  const { dist } = document;
  return {
    name: document.name,
    version: document.version,
    integrity: dist.integrity ?? null,
    signatures: (dist.signatures ?? []).map(({ keyid, sig }) => ({
      keyId: keyid,
      raw: toRawSignature(fromBase64(sig)),
    })),
    publishedAt: publishedAt ? new Date(publishedAt) : null,
    publisher: document._npmUser?.name ?? null,
    hasPublishRecord: dist.attestations !== undefined,
  };
}
