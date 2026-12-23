import { fromBase64, toBase64, toHex, utf8 } from "./bytes.js";
import type * as registry from "./generated/registry.js";
import { encodeName, requestNpm, type NpmOptions } from "./npm.js";
import { toRawSignature, verifyP256 } from "./signature.js";
import { hash } from "@stellar/stellar-sdk/base";

const NPM_PREDICATES = "https://github.com/npm/attestation/";
const PUBLISH_PREDICATE = `${NPM_PREDICATES}tree/main/specs/publish/v0.1`;
/** Rekor v1's log ID. */
const LOG_ID = "c0d23d6ad406973f9559f3ba2d1ca01f84147d8ffc5b8445c224f98b9591801d";
/** Rekor v1's public key, https://rekor.sigstore.dev/api/v1/log/publicKey */
export const REKOR_KEY =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE2G2Y+2tabdTV5BcGiBIx0a9fAFwrkBbmLSGtks4L3qX6yYY0zufBnhC8Ur/iy55GhWP/9A/bY2LhC30M9+RYtw==";
/** npm's attestation key. The registry contract is bound to the same one. */
export const NPM_ATTESTATION_KEY =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEY6Ya7W++7aUPzvMTrezH6Ycx3c+HOKYCcNGybJZSCJq/fd7Qa8uuAKtdIkUQtQiEKERhAmE5lMMJhP8OkDOa2g==";

/** Sigstore's signed record of one npm publication, in the shape the registry contract takes. */
export interface TimeProof {
  envelopeHash: string;
  dsseSignature: string;
  integratedTime: bigint;
  logIndex: bigint;
  signedEntryTimestamp: Uint8Array<ArrayBuffer>;
}

/**
 * The record exists but the contract cannot check it, for example because Rekor stopped issuing
 * signed entry timestamps. Never treat this as a missing record.
 */
export class UnsupportedRecordError extends Error {
  constructor(reason: string) {
    super(`Unsupported publish record: ${reason}`);
    this.name = "UnsupportedRecordError";
  }
}

interface AttestationsDocument {
  attestations: {
    predicateType: string;
    bundle: { verificationMaterial?: { tlogEntries?: LogEntry[] } };
  }[];
}

interface LogEntry {
  logIndex?: string;
  integratedTime?: string;
  inclusionPromise?: { signedEntryTimestamp?: string };
  canonicalizedBody?: string;
}

interface LogBody {
  kind: string;
  apiVersion: string;
  spec: {
    envelopeHash?: { value: string };
    signatures?: { signature: string }[];
  };
}

/** Reads npm's publish record for a release. Returns null if npm has none. */
export async function getTimeProof(
  name: string,
  version: string,
  options?: NpmOptions,
): Promise<TimeProof | null> {
  const path = `-/npm/v1/attestations/${encodeName(name)}@${encodeURIComponent(version)}`;
  const response = await requestNpm(path, { ...options, emptyOn: [404] });
  return response && parseTimeProof((await response.json()) as AttestationsDocument);
}

export function parseTimeProof(document: AttestationsDocument): TimeProof | null {
  const record = document.attestations.find((a) => a.predicateType === PUBLISH_PREDICATE);
  if (!record) {
    const newer = document.attestations.find((a) => a.predicateType.startsWith(NPM_PREDICATES));
    if (newer) throw new UnsupportedRecordError(newer.predicateType);
    return null;
  }

  const entry = record.bundle.verificationMaterial?.tlogEntries?.[0];
  const timestamp = entry?.inclusionPromise?.signedEntryTimestamp;
  if (!entry?.canonicalizedBody || !entry.logIndex) throw new UnsupportedRecordError("no log entry");
  if (!timestamp || !entry.integratedTime) {
    throw new UnsupportedRecordError("no signed entry timestamp");
  }
  const body = JSON.parse(atob(entry.canonicalizedBody)) as LogBody;
  const envelopeHash = body.spec.envelopeHash?.value;
  const signatures = body.spec.signatures ?? [];
  if (body.kind !== "dsse" || body.apiVersion !== "0.0.1" || !envelopeHash || !signatures[0]) {
    throw new UnsupportedRecordError(`entry type ${body.kind} ${body.apiVersion}`);
  }
  return {
    envelopeHash,
    dsseSignature: signatures[0].signature,
    integratedTime: BigInt(entry.integratedTime),
    logIndex: BigInt(entry.logIndex),
    signedEntryTimestamp: toRawSignature(fromBase64(timestamp)),
  };
}

/** The record as the registry contract takes it. */
export function timeProofArgument(proof: TimeProof): registry.TimeProof {
  return {
    envelope_hash: utf8(proof.envelopeHash),
    dsse_signature: utf8(proof.dsseSignature),
    integrated_time: proof.integratedTime,
    log_index: proof.logIndex,
    signed_entry_timestamp: proof.signedEntryTimestamp,
  };
}

/** Repeats the contract's check locally, so nobody pays a fee for a proof that would fail. */
export async function verifyTimeProof(
  release: { name: string; version: string; integrity: string },
  proof: TimeProof,
  rekorPoint: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const { name, version, integrity } = release;
  const sha512 = toHex(fromBase64(integrity.replace(/^sha512-/, "")));
  const statement = JSON.stringify({
    _type: "https://in-toto.io/Statement/v0.1",
    subject: [{ name: `pkg:npm/${name.replace(/^@/, "%40")}@${version}`, digest: { sha512 } }],
    predicateType: PUBLISH_PREDICATE,
    predicate: { name, version, registry: "https://registry.npmjs.org" },
  });
  const pem = `-----BEGIN PUBLIC KEY-----\n${wrap(NPM_ATTESTATION_KEY)}\n-----END PUBLIC KEY-----\n`;
  const body = JSON.stringify({
    apiVersion: "0.0.1",
    kind: "dsse",
    spec: {
      envelopeHash: { algorithm: "sha256", value: proof.envelopeHash },
      payloadHash: { algorithm: "sha256", value: toHex(hash(statement)) },
      signatures: [{ signature: proof.dsseSignature, verifier: toBase64(utf8(pem)) }],
    },
  });
  // JSON.stringify cannot print a bigint, and a log index may outgrow a double.
  const entry =
    `{"body":"${toBase64(utf8(body))}","integratedTime":${proof.integratedTime},` +
    `"logID":"${LOG_ID}","logIndex":${proof.logIndex}}`;
  return verifyP256(rekorPoint, utf8(entry), proof.signedEntryTimestamp);
}

function wrap(base64: string): string {
  return base64.replace(/(.{64})(?=.)/g, "$1\n");
}
