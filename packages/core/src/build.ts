import { concat, fromBase64, toHex, utf8 } from "./bytes.js";
import type * as registry from "./generated/registry.js";
import { encodeName, requestNpm, type NpmOptions, type Release } from "./npm.js";
import { publicKeyPoint, toRawSignature, verifyP256 } from "./signature.js";
import { UnsupportedRecordError } from "./sigstore.js";

const NPM_PREDICATES = "https://github.com/npm/attestation/";
const PREDICATE = "https://slsa.dev/provenance/v1";
/** GitLab's builds and npm's first GitHub builds of 2023 use it. The contract does not take it. */
const OLD_PREDICATE = "https://slsa.dev/provenance/v0.2";
const PAYLOAD_TYPE = "application/vnd.in-toto+json";
/** Sigstore's certificate log of 2022. The registry contract is bound to the same one. */
const LOG_KEY =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEiPSlFi0CmFTfEjCUqF9HuCEcYXNKAaYalIJmBZ8yyezPjTqhxrKBpMnaocVtLJBI1eM3uXnQzQGAJdJ4gs9Fyw==";
/** Number of that log in a proof. A record's own logs count from 1. */
const BUILT_IN_LOG = 0;
/** SHA-256 of Fulcio's intermediate public key. */
const ISSUER = "w1XuU9aeaKreBOXGzCAs+sEfvKpn6aK6emTO0q7IzNA=";
const GITHUB = "https://token.actions.githubusercontent.com";

const EXTENSION = [0x2b, 6, 1, 4, 1, 0x83, 0xbf, 0x30, 1];
const VOUCHER = toHex(Uint8Array.from([...EXTENSION, 8]));
const REPOSITORY_URL = toHex(Uint8Array.from([...EXTENSION, 12]));
const REPOSITORY = toHex(Uint8Array.from([...EXTENSION, 15]));
/** The log's stamp, which the log did not sign itself. */
const STAMPS = toHex(Uint8Array.from([0x2b, 6, 1, 4, 1, 0xd6, 0x79, 2, 4, 2]));

type Data = Uint8Array<ArrayBuffer>;

/** Who built a release, by the certificate Sigstore issued to that build. */
export interface Build {
  /**
   * GitHub's number for the repository. It survives a rename and is never given out again. Empty
   * if someone other than GitHub vouched for the build.
   */
  repository: string;
  repositoryUrl: string;
  record: Attestation;
}

/** The record of a build in the shape the registry contract takes. */
export interface BuildProof {
  certificate: Data;
  loggedAt: bigint;
  logSignature: Data;
  statement: Data;
  signature: Data;
  /** The key the certificate was issued for. */
  key: Data;
}

interface Attestation {
  predicateType: string;
  bundle: {
    verificationMaterial?: {
      certificate?: { rawBytes: string };
      x509CertificateChain?: { certificates: { rawBytes: string }[] };
    };
    dsseEnvelope?: { payload: string; payloadType: string; signatures: { sig: string }[] };
  };
}

interface AttestationsDocument {
  attestations: Attestation[];
}

/** Reads who built a release. Returns null if npm has no record of it. */
export async function getBuild(
  name: string,
  version: string,
  options?: NpmOptions,
): Promise<Build | null> {
  const path = `-/npm/v1/attestations/${encodeName(name)}@${encodeURIComponent(version)}`;
  const response = await requestNpm(path, { ...options, emptyOn: [404] });
  return response && parseBuild((await response.json()) as AttestationsDocument);
}

/**
 * The repository a release came from, for showing it. Null if npm or the record does not say, so
 * a missing answer here never hides what npm did answer.
 */
export async function readBuilder(
  release: Release,
  options?: NpmOptions,
): Promise<{ url: string; number: string | null } | null> {
  if (!release.hasPublishRecord) return null;
  const build = await getBuild(release.name, release.version, options).catch(() => null);
  if (!build?.repositoryUrl) return null;
  return { url: build.repositoryUrl, number: build.repository || null };
}

/**
 * Asks nothing more of the record than its certificate, so that a build of another repository is
 * recognised however its record is written.
 */
export function parseBuild({ attestations }: AttestationsDocument): Build | null {
  if (attestations.length === 0) return null;
  const record =
    attestations.find(({ predicateType }) => predicateType === PREDICATE) ??
    attestations.find(({ predicateType }) => !predicateType.startsWith(NPM_PREDICATES));
  if (!record) throw new UnsupportedRecordError("no build statement");
  const { extensions } = readCertificate(record);
  const text = (id: string) => {
    const value = extensions.find((extension) => extension.id === id)?.value;
    return value ? new TextDecoder().decode(elements(value)[0]!.content) : "";
  };
  return {
    repository: text(VOUCHER) === GITHUB ? text(REPOSITORY) : "",
    repositoryUrl: text(REPOSITORY_URL),
    record,
  };
}

/**
 * Returns null for a type of 2023, which the contract does not take. Raises an error for anything
 * nobody here can check: that must never count as a missing record.
 */
export function readBuildProof({ record }: Build): BuildProof | null {
  if (record.predicateType === OLD_PREDICATE) return null;
  const envelope = record.bundle.dsseEnvelope;
  const signature = envelope?.signatures[0]?.sig;
  if (record.predicateType !== PREDICATE || !signature || envelope?.payloadType !== PAYLOAD_TYPE) {
    throw new UnsupportedRecordError(`build statement ${record.predicateType}`);
  }
  const { fields, extensions } = readCertificate(record);
  const stamps = extensions.find(({ id }) => id === STAMPS);
  if (!stamps) throw new UnsupportedRecordError("a certificate without a log's stamp");
  // List length, stamp length, version, log ID, time, extensions length, algorithm, signature.
  const stamp = elements(stamps.value)[0]!.content;
  const size = (at: number) => (stamp[at]! << 8) | stamp[at + 1]!;
  if (size(0) !== size(2) + 2 || size(45) !== 0) {
    throw new UnsupportedRecordError("more than one stamp, or one of a new type");
  }
  // Without the stamp, these are the bytes the log signed.
  const rest = extensions.filter((extension) => extension !== stamps).map(({ whole }) => whole);
  return {
    certificate: encode(
      0x30,
      ...fields.slice(0, -1).map(({ whole }) => whole),
      encode(0xa3, encode(0x30, ...rest)),
    ),
    loggedAt: new DataView(stamp.buffer, stamp.byteOffset).getBigUint64(37),
    logSignature: rawSignature(stamp.slice(51, 51 + size(49))),
    statement: fromBase64(envelope.payload),
    signature: rawSignature(fromBase64(signature)),
    key: elements(fields[6]!.content)[1]!.content.slice(1),
  };
}

function rawSignature(der: Data): Data {
  try {
    return toRawSignature(der);
  } catch {
    throw new UnsupportedRecordError("a signature of another kind");
  }
}

/** The record as the registry contract takes it. */
export function buildProofArgument(proof: BuildProof): registry.BuildProof {
  return {
    certificate: proof.certificate,
    logged_at: proof.loggedAt,
    log_signature: proof.logSignature,
    statement: proof.statement,
    signature: proof.signature,
    log: BUILT_IN_LOG,
  };
}

/** Repeats the contract's check locally, except for the repository, which the caller compares. */
export async function verifyBuildProof(
  release: { name: string; version: string; integrity: string },
  proof: BuildProof,
): Promise<boolean> {
  const { certificate, statement } = proof;
  const time = new DataView(new ArrayBuffer(8));
  time.setBigUint64(0, proof.loggedAt);
  const stamped = concat(
    Uint8Array.from([0, 0]),
    new Uint8Array(time.buffer),
    Uint8Array.from([0, 1, ...fromBase64(ISSUER)]),
    Uint8Array.from([certificate.length >> 16, certificate.length >> 8, certificate.length]),
    certificate,
    Uint8Array.from([0, 0]),
  );
  const { name, version, integrity } = release;
  const sha512 = toHex(fromBase64(integrity.replace(/^sha512-/, "")));
  const beginning = JSON.stringify({
    _type: "https://in-toto.io/Statement/v1",
    subject: [{ name: `pkg:npm/${name.replace(/^@/, "%40")}@${version}`, digest: { sha512 } }],
    predicateType: PREDICATE,
  }).replace(/}$/, ",");
  if (!new TextDecoder().decode(statement).startsWith(beginning)) return false;
  const signed = `DSSEv1 ${PAYLOAD_TYPE.length} ${PAYLOAD_TYPE} ${statement.length} `;
  return (
    (await verifyP256(publicKeyPoint(LOG_KEY), stamped, proof.logSignature)) &&
    (await verifyP256(proof.key, concat(utf8(signed), statement), proof.signature))
  );
}

interface Element {
  tag: number;
  /** The element with its tag and length. */
  whole: Data;
  content: Data;
}

/** Splits DER into its elements. */
function elements(der: Data): Element[] {
  const found: Element[] = [];
  for (let at = 0; at < der.length; ) {
    let length = der[at + 1]!;
    let start = at + 2;
    if (length >= 0x80) {
      const count = length & 0x7f;
      if (count < 1 || count > 2) throw new UnsupportedRecordError("unreadable certificate");
      length = 0;
      for (let i = 0; i < count; i++) length = (length << 8) | der[start++]!;
    }
    const end = start + length;
    if (!(end <= der.length)) throw new UnsupportedRecordError("unreadable certificate");
    found.push({ tag: der[at]!, whole: der.slice(at, end), content: der.slice(start, end) });
    at = end;
  }
  return found;
}

function encode(tag: number, ...parts: Data[]): Data {
  const content = concat(...parts);
  const { length } = content;
  const size =
    length < 0x80 ? [length] : length < 0x100 ? [0x81, length] : [0x82, length >> 8, length & 0xff];
  return concat(Uint8Array.from([tag, ...size]), content);
}

/** Splits a build's certificate into its fields and extensions. */
function readCertificate({ bundle: { verificationMaterial: material } }: Attestation) {
  const der =
    material?.certificate?.rawBytes ?? material?.x509CertificateChain?.certificates[0]?.rawBytes;
  if (!der) throw new UnsupportedRecordError("no certificate");
  const [signed] = elements(elements(fromBase64(der))[0]!.content);
  const fields = elements(signed!.content);
  const wrapped = fields.at(-1);
  if (wrapped?.tag !== 0xa3) throw new UnsupportedRecordError("a certificate without extensions");
  const extensions = elements(elements(wrapped.content)[0]!.content).map(({ whole, content }) => {
    const parts = elements(content);
    return { whole, id: toHex(parts[0]!.content), value: parts.at(-1)!.content };
  });
  return { fields, extensions };
}
