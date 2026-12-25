import { readBuilder } from "./build.js";
import { measureCoverage, type Coverage } from "./coverage.js";
import { NpmError, getNpmKeys, getPackage, type NpmKey, type NpmOptions, type Release } from "./npm.js";
import { verifyNpmSignature } from "./signature.js";

const NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i;
const TIMEOUT_MS = 30_000;

/** What `fusebell check --json` prints. Keep field names and order: scripts read them. */
export interface CheckResult {
  name: string;
  version: string;
  publishedAt: string | undefined;
  publishedBy: string | null;
  signatureValid: boolean;
  hasPublishRecord: boolean;
  /** npm accounts that can publish the next release. */
  maintainers: string[];
  coverage: Coverage;
  /** The repository whose build npm has a record of, with GitHub's number for it. */
  builtBy: { url: string; number: string | null } | null;
}

/** Splits `name`, `name@1.2.3` and `@scope/name@tag`. */
export function parseSpec(spec: string): { name: string; wanted: string } {
  const at = spec.indexOf("@", 1);
  const name = at === -1 ? spec : spec.slice(0, at);
  const wanted = at === -1 ? "latest" : spec.slice(at + 1);
  if (!NAME.test(name) || !wanted) throw new Error(`Not a valid package: ${spec}`);
  return { name, wanted };
}

/** True only if a key npm used at the time signed exactly this name, version and content. */
export async function isSignedByNpm(release: Release, keys: NpmKey[]): Promise<boolean> {
  const { name, version, integrity, publishedAt } = release;
  if (!integrity) return false;
  for (const { keyId, raw } of release.signatures) {
    const key = keys.find((candidate) => candidate.id === keyId);
    if (!key?.point || (key.expires && !(publishedAt && publishedAt < key.expires))) continue;
    if (await verifyNpmSignature(key.point, { name, version, integrity }, raw)) return true;
  }
  return false;
}

/** `keys` replaces npm's key list, which npm does not let browsers read. */
export async function check(
  spec: string,
  { keys: knownKeys, ...options }: NpmOptions & { keys?: NpmKey[] } = {},
): Promise<CheckResult> {
  const { name, wanted } = parseSpec(spec);
  const request = { signal: AbortSignal.timeout(TIMEOUT_MS), ...options };
  const [pkg, keys] = await Promise.all([
    getPackage(name, request).catch((error: unknown) => {
      if (error instanceof NpmError && error.status === 404) return null;
      throw error;
    }),
    knownKeys ?? getNpmKeys(request),
  ]);
  if (!pkg || pkg.releases.length === 0) throw new Error(`${name} is not on npm`);

  const version = Object.hasOwn(pkg.tags, wanted) ? pkg.tags[wanted]! : wanted;
  const publishedAt = pkg.publishedAt.get(version);
  const release = pkg.releases.find((candidate) => candidate.version === version);
  if (!release) {
    throw new Error(
      publishedAt
        ? `${name}@${version} was published on ${publishedAt} and has been removed from npm`
        : `${name}@${version} does not exist on npm`,
    );
  }
  return {
    name,
    version,
    publishedAt,
    publishedBy: release.publisher,
    signatureValid: await isSignedByNpm(release, keys),
    hasPublishRecord: release.hasPublishRecord,
    maintainers: pkg.maintainers,
    coverage: measureCoverage(pkg),
    builtBy: await readBuilder(release, request),
  };
}
