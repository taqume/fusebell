//! What npm signs, how a report is sealed, and which releases predate a record.

use soroban_sdk::{xdr::ToXdr, Address, Bytes, BytesN, Env};

use crate::storage::{self, Id};
use crate::types::Error;

const MAX_NAME: u32 = 214;
/// npm's own limit.
const MAX_VERSION: u32 = 256;
/// `sha512-` followed by 88 base64 characters.
pub const INTEGRITY_LEN: u32 = 95;
/// Bytes kept from each version's SHA-256 in a baseline.
const DIGEST_LEN: u32 = 16;

pub fn record_id(e: &Env, name: &Bytes, owner: &Address) -> Id {
    let mut data = name.clone();
    data.push_back(0);
    data.append(&owner.to_xdr(e));
    e.crypto().sha256(&data).to_bytes()
}

/// Rejects characters that npm never allows in a name and that could shift a field boundary in
/// the signed message or in the publish statement.
pub fn check_name(name: &Bytes) -> Result<(), Error> {
    let valid = |c: u8| c.is_ascii_graphic() && !matches!(c, b'"' | b'\\' | b':');
    if name.is_empty() || name.len() > MAX_NAME || !name.iter().all(valid) {
        return Err(Error::InvalidName);
    }
    Ok(())
}

pub fn check_version(version: &Bytes) -> Result<(), Error> {
    let valid = |c: u8| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'+' | b'-');
    if version.is_empty() || version.len() > MAX_VERSION || !version.iter().all(valid) {
        return Err(Error::InvalidVersion);
    }
    Ok(())
}

/// A GitHub repository number.
pub fn check_repository(repository: &Bytes) -> Result<(), Error> {
    if repository.is_empty()
        || repository.len() > 20
        || !repository.iter().all(|c| c.is_ascii_digit())
    {
        return Err(Error::InvalidRepository);
    }
    Ok(())
}

pub fn check_integrity(integrity: &Bytes) -> Result<(), Error> {
    let prefix = Bytes::from_slice(integrity.env(), b"sha512-");
    if integrity.len() != INTEGRITY_LEN || integrity.slice(..7) != prefix {
        return Err(Error::InvalidIntegrity);
    }
    Ok(())
}

/// Traps unless `signature` is npm's signature over `name@version:integrity`.
pub fn verify_npm_signature(
    e: &Env,
    key: &BytesN<65>,
    name: &Bytes,
    version: &Bytes,
    integrity: &Bytes,
    signature: &BytesN<64>,
) {
    let mut message = name.clone();
    message.push_back(b'@');
    message.append(version);
    message.push_back(b':');
    message.append(integrity);
    e.crypto()
        .secp256r1_verify(key, &e.crypto().sha256(&message), signature);
}

/// Finds the seal a hunter left before revealing the evidence. The hunter's address is part of
/// the hash, so a copied report opens nothing. So is the record's owner: whoever hijacked the
/// package could register it too, and would otherwise use up every hunter's seal there. Returns
/// the hash and the time it was sealed.
pub fn open_seal(
    e: &Env,
    name: &Bytes,
    version: &Bytes,
    signature: &BytesN<64>,
    owner: &Address,
    hunter: &Address,
    salt: &BytesN<32>,
) -> Result<(BytesN<32>, u64), Error> {
    let mut data = name.clone();
    data.append(version);
    data.append(signature.as_ref());
    data.append(&owner.to_xdr(e));
    data.append(&hunter.to_xdr(e));
    data.append(salt.as_ref());
    let hash = e.crypto().sha256(&data).to_bytes();

    let (time, ledger) = storage::seal(e, &hash).ok_or(Error::SealNotFound)?;
    if e.ledger().sequence() <= ledger {
        return Err(Error::SealTooFresh);
    }
    Ok((hash, time))
}

pub fn check_baseline(baseline: &Bytes) -> Result<(), Error> {
    if !baseline.len().is_multiple_of(DIGEST_LEN) {
        return Err(Error::InvalidBaseline);
    }
    let mut at = DIGEST_LEN;
    while at < baseline.len() {
        if baseline.slice(at - DIGEST_LEN..at) >= baseline.slice(at..at + DIGEST_LEN) {
            return Err(Error::InvalidBaseline);
        }
        at += DIGEST_LEN;
    }
    Ok(())
}

/// Binary search in the sorted baseline.
pub fn in_baseline(e: &Env, id: &Id, version: &Bytes) -> bool {
    let baseline = storage::baseline(e, id);
    let digest: Bytes = e.crypto().sha256(version).to_bytes().into();
    let target = digest.slice(..DIGEST_LEN);

    let (mut low, mut high) = (0, baseline.len() / DIGEST_LEN);
    while low < high {
        let middle = (low + high) / 2;
        let entry = baseline.slice(middle * DIGEST_LEN..(middle + 1) * DIGEST_LEN);
        if entry == target {
            return true;
        }
        if entry < target {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    false
}
