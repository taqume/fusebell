//! Proves which GitHub repository built a release, using the certificate Sigstore issued to that
//! build.
//!
//! Fulcio signs its certificates with P-384, which the network cannot check. Sigstore's
//! certificate log countersigns each of them with P-256, and only accepts what Fulcio issued.

use soroban_sdk::{Bytes, BytesN, Env};

use crate::time_proof::{decode_integrity, Text};
use crate::types::{BuildProof, Error};

/// Sigstore's certificate log of 2022, uncompressed P-256 key.
const LOG_KEY: [u8; 65] = [
    0x04, 0x88, 0xf4, 0xa5, 0x16, 0x2d, 0x02, 0x98, 0x54, 0xdf, 0x12, 0x30, 0x94, 0xa8, 0x5f, 0x47,
    0xb8, 0x21, 0x1c, 0x61, 0x73, 0x4a, 0x01, 0xa6, 0x1a, 0x94, 0x82, 0x66, 0x05, 0x9f, 0x32, 0xc9,
    0xec, 0xcf, 0x8d, 0x3a, 0xa1, 0xc6, 0xb2, 0x81, 0xa4, 0xc9, 0xda, 0xa1, 0xc5, 0x6d, 0x2c, 0x90,
    0x48, 0xd5, 0xe3, 0x37, 0xb9, 0x79, 0xd0, 0xcd, 0x01, 0x80, 0x25, 0xd2, 0x78, 0x82, 0xcf, 0x45,
    0xcb,
];
/// SHA-256 of the public key of Fulcio's intermediate.
pub const ISSUER: [u8; 32] = [
    0xc3, 0x55, 0xee, 0x53, 0xd6, 0x9e, 0x68, 0xaa, 0xde, 0x04, 0xe5, 0xc6, 0xcc, 0x20, 0x2c, 0xfa,
    0xc1, 0x1f, 0xbc, 0xaa, 0x67, 0xe9, 0xa2, 0xba, 0x7a, 0x64, 0xce, 0xd2, 0xae, 0xc8, 0xcc, 0xd0,
];
const MAX_CERTIFICATE: usize = 4_096;
const MAX_STATEMENT: u32 = 8_192;

/// Fulcio's extensions: who vouched for the build, and the repository's number.
const VOUCHER: &[u8] = &[0x2b, 6, 1, 4, 1, 0x83, 0xbf, 0x30, 1, 8];
const REPOSITORY: &[u8] = &[0x2b, 6, 1, 4, 1, 0x83, 0xbf, 0x30, 1, 15];
const GITHUB: &[u8] = b"https://token.actions.githubusercontent.com";
/// A P-256 key as certificates store it, up to the point itself.
const P256: &[u8] = &[
    0x30, 0x13, 6, 7, 0x2a, 0x86, 0x48, 0xce, 0x3d, 2, 1, 6, 8, 0x2a, 0x86, 0x48, 0xce, 0x3d, 3, 1,
    7, 3, 0x42, 0,
];
const SEQUENCE: u8 = 0x30;

/// A certificate log and the authority whose certificates it stamps.
pub struct Log {
    pub key: BytesN<65>,
    pub issuer: [u8; 32],
}

impl Log {
    pub fn built_in(e: &Env) -> Self {
        Log {
            key: BytesN::from_array(e, &LOG_KEY),
            issuer: ISSUER,
        }
    }
}

/// Fails unless the certificate was stamped at most `max_age` seconds before `at`, and not later.
/// A certificate and its key never expire here by themselves: without this, whoever once ran code
/// in the repository's pipeline could refute true claims for ever.
pub fn check_age(proof: &BuildProof, at: u64, max_age: u64) -> Result<(), Error> {
    let age = at.saturating_mul(1_000).checked_sub(proof.logged_at);
    if age.is_none_or(|age| age > max_age.saturating_mul(1_000)) {
        return Err(Error::CertificateAge);
    }
    Ok(())
}

/// Fails unless `repository`, a GitHub repository number, built exactly this file.
/// The caller has already checked `name`, `version` and `integrity`.
pub fn verify(
    e: &Env,
    log: &Log,
    repository: &Bytes,
    name: &Bytes,
    version: &Bytes,
    integrity: &Bytes,
    proof: &BuildProof,
) -> Result<(), Error> {
    let size = proof.certificate.len() as usize;
    if size > MAX_CERTIFICATE || proof.statement.len() > MAX_STATEMENT {
        return Err(Error::InvalidBuildProof);
    }
    // Traps unless the log stamped this certificate.
    let stamped = e.crypto().sha256(&stamped_message(e, proof, &log.issuer));
    e.crypto()
        .secp256r1_verify(&log.key, &stamped, &proof.log_signature);

    let mut buffer = [0u8; MAX_CERTIFICATE];
    proof.certificate.copy_into_slice(&mut buffer[..size]);
    let (key, built_by) = read_certificate(&buffer[..size]).ok_or(Error::InvalidBuildProof)?;
    if Bytes::from_slice(e, built_by) != *repository {
        return Err(Error::InvalidBuildProof);
    }

    let subject = subject(name, version, &decode_integrity(integrity)?).to_bytes(e);
    if proof.statement.len() < subject.len() || proof.statement.slice(..subject.len()) != subject {
        return Err(Error::InvalidBuildProof);
    }
    let mut envelope = Text::<80>::new();
    envelope.push(b"DSSEv1 28 application/vnd.in-toto+json ");
    envelope.push_number(proof.statement.len().into());
    envelope.push(b" ");
    let mut message = envelope.to_bytes(e);
    message.append(&proof.statement);
    let digest = e.crypto().sha256(&message);
    let key = BytesN::from_array(e, &key);
    e.crypto().secp256r1_verify(&key, &digest, &proof.signature);
    Ok(())
}

/// What a log signs when it stamps a certificate (RFC 6962, section 3.2).
pub fn stamped_message(e: &Env, proof: &BuildProof, issuer: &[u8; 32]) -> Bytes {
    let mut message = Bytes::from_slice(e, &[0, 0]);
    message.extend_from_array(&proof.logged_at.to_be_bytes());
    message.extend_from_array(&[0, 1]);
    message.extend_from_array(issuer);
    message.extend_from_slice(&proof.certificate.len().to_be_bytes()[1..]);
    message.append(&proof.certificate);
    message.extend_from_array(&[0, 0]);
    message
}

/// The beginning of the statement, which names the release and its file.
fn subject(name: &Bytes, version: &Bytes, sha512: &[u8]) -> Text<900> {
    let mut out = Text::new();
    out.push(b"{\"_type\":\"https://in-toto.io/Statement/v1\",\"subject\":[{\"name\":\"pkg:npm/");
    out.push_package(name);
    out.push(b"@");
    out.push_bytes(version);
    out.push(b"\",\"digest\":{\"sha512\":\"");
    out.push_hex(sha512);
    out.push(b"\"}}],\"predicateType\":\"https://slsa.dev/provenance/v1\",");
    out
}

/// Returns the build's key and its repository's number, if GitHub vouched for the build.
pub fn read_certificate(der: &[u8]) -> Option<([u8; 65], &[u8])> {
    let (tag, mut fields, rest) = element(der)?;
    if tag != SEQUENCE || !rest.is_empty() {
        return None;
    }
    // Version, serial number, algorithm, issuer, validity, subject.
    for _ in 0..6 {
        fields = element(fields)?.2;
    }
    let (_, key, rest) = element(fields)?;
    let key = key.strip_prefix(P256)?.try_into().ok()?;

    let (tag, wrapped, _) = element(rest)?;
    let (_, mut extensions, _) = element(wrapped)?;
    if tag != 0xa3 {
        return None;
    }
    let (mut voucher, mut repository) = (None, None);
    while !extensions.is_empty() {
        let (_, extension, next) = element(extensions)?;
        extensions = next;
        let (_, id, value) = element(extension)?;
        if id == VOUCHER {
            voucher = Some(text(value)?);
        } else if id == REPOSITORY {
            repository = Some(text(value)?);
        }
    }
    if voucher? != GITHUB {
        return None;
    }
    Some((key, repository?))
}

/// The UTF-8 string inside an extension's value.
fn text(value: &[u8]) -> Option<&[u8]> {
    let (_, wrapped, _) = element(value)?;
    let (tag, text, _) = element(wrapped)?;
    (tag == 0x0c).then_some(text)
}

/// Splits DER into the first element's tag, its content and what follows it.
fn element(der: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&tag, der) = der.split_first()?;
    let (&first, mut der) = der.split_first()?;
    let mut size = usize::from(first);
    if first >= 0x80 {
        size = 0;
        let count = usize::from(first & 0x7f);
        if count == 0 || count > 2 {
            return None;
        }
        for _ in 0..count {
            let (&byte, rest) = der.split_first()?;
            size = size << 8 | usize::from(byte);
            der = rest;
        }
    }
    if size > der.len() {
        return None;
    }
    let (content, rest) = der.split_at(size);
    Some((tag, content, rest))
}
