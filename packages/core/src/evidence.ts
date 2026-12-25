import { Address, StrKey, hash } from "@stellar/stellar-sdk/base";
import { compareBytes, concat, utf8 } from "./bytes.js";

const DIGEST_LENGTH = 16;
const GUARD_PREFIX = "0.0.0-guard.";

/** The version a team publishes once to link its package to its Stellar account. */
export function guardVersion(owner: string): string {
  return GUARD_PREFIX + owner;
}

/** The account a guard version names, or null for any other version. */
export function guardOwner(version: string): string | null {
  const owner = version.startsWith(GUARD_PREFIX) ? version.slice(GUARD_PREFIX.length) : "";
  return StrKey.isValidEd25519PublicKey(owner) ? owner : null;
}

export function addressXdr(address: string): Uint8Array {
  return Address.fromString(address).toScVal().toXdr();
}

/** Identifies a record in the registry's events. */
export function recordId(name: string, owner: string): Uint8Array {
  return hash(concat(utf8(name), new Uint8Array(1), addressXdr(owner)));
}

/** How the registry remembers a version that existed before the record. */
export function versionDigest(version: string): Uint8Array {
  return hash(utf8(version)).slice(0, DIGEST_LENGTH);
}

/** The registry's list of releases that existed before the record, in the order it expects. */
export function buildBaseline(versions: Iterable<string>): Uint8Array {
  const digests = Array.from(new Set(versions), versionDigest);
  return concat(...digests.sort(compareBytes));
}

/** Commits to a report in one owner's record. The hunter is inside, so a copy is worthless. */
export function sealHash(evidence: {
  name: string;
  version: string;
  signature: Uint8Array;
  owner: string;
  hunter: string;
  salt: Uint8Array;
}): Uint8Array {
  const { name, version, signature, owner, hunter, salt } = evidence;
  if (signature.length !== 64 || salt.length !== 32) {
    throw new Error("A seal needs a 64-byte signature and a 32-byte salt");
  }
  const addresses = [addressXdr(owner), addressXdr(hunter)];
  return hash(concat(utf8(name), utf8(version), signature, ...addresses, salt));
}
