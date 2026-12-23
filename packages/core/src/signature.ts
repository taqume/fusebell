import { concat, fromBase64, utf8 } from "./bytes.js";

const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
/** DER header of an uncompressed P-256 public key. The 65-byte point follows it. */
const SPKI_HEADER_LENGTH = 26;
const POINT_LENGTH = 65;

/** The text npm signs for every release. */
export function signedMessage(name: string, version: string, integrity: string): string {
  return `${name}@${version}:${integrity}`;
}

/**
 * Converts a DER ECDSA signature to the 64-byte `r || s` form Stellar verifies. Stellar accepts
 * only the lower of the two valid `s` values, so `s` is normalised.
 */
export function toRawSignature(der: Uint8Array): Uint8Array<ArrayBuffer> {
  const malformed = () => new Error("Malformed DER signature");
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw malformed();

  let at = 2;
  const readInteger = (): bigint => {
    const length = der[at + 1];
    if (der[at] !== 0x02 || !length || at + 2 + length > der.length) throw malformed();
    let value = 0n;
    for (const byte of der.subarray(at + 2, at + 2 + length)) value = (value << 8n) | BigInt(byte);
    at += 2 + length;
    if (value === 0n || value >= P256_ORDER) throw malformed();
    return value;
  };
  const r = readInteger();
  const s = readInteger();
  if (at !== der.length) throw malformed();
  return concat(to32Bytes(r), to32Bytes(s > P256_ORDER / 2n ? P256_ORDER - s : s));
}

function to32Bytes(value: bigint): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return out;
}

/** Extracts the 65-byte point from a base64 SPKI key, the form npm and Sigstore publish. */
export function publicKeyPoint(spkiBase64: string): Uint8Array<ArrayBuffer> {
  const spki = fromBase64(spkiBase64);
  const point = spki.slice(-POINT_LENGTH);
  if (spki.length !== SPKI_HEADER_LENGTH + POINT_LENGTH || point[0] !== 0x04) {
    throw new Error("Expected an uncompressed P-256 public key");
  }
  return point;
}

/** Verifies a raw P-256 signature over the SHA-256 of `message`. */
export async function verifyP256(
  point: Uint8Array<ArrayBuffer>,
  message: Uint8Array<ArrayBuffer>,
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const curve = { name: "ECDSA", namedCurve: "P-256" };
  const key = await crypto.subtle.importKey("raw", point, curve, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, message);
}

export function verifyNpmSignature(
  point: Uint8Array<ArrayBuffer>,
  release: { name: string; version: string; integrity: string },
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const message = signedMessage(release.name, release.version, release.integrity);
  return verifyP256(point, utf8(message), signature);
}
