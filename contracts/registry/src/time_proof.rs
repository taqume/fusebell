//! Proves when npm logged a release, using the entry Sigstore Rekor signed for it.
//!
//! The contract never parses JSON. It rebuilds the exact bytes Rekor signed from values it
//! already trusts, so a proof for another package, version or file cannot fit.

use soroban_sdk::{Bytes, Env};

use crate::evidence::INTEGRITY_LEN;
use crate::types::{Error, TimeProof};

/// npm's attestation key as Rekor stores it: base64 of the PEM file.
const NPM_VERIFIER: &[u8] = b"LS0tLS1CRUdJTiBQVUJMSUMgS0VZLS0tLS0KTUZrd0V3WUhLb1pJemowQ0FRWUlLb1pJemowREFRY0RRZ0FFWTZZYTdXKys3YVVQenZNVHJlekg2WWN4M2MrSApPS1lDY05HeWJKWlNDSnEvZmQ3UWE4dXVBS3RkSWtVUXRRaUVLRVJoQW1FNWxNTUpoUDhPa0RPYTJnPT0KLS0tLS1FTkQgUFVCTElDIEtFWS0tLS0tCg==";
/// Rekor v1's log ID.
const LOG_ID: &[u8] = b"c0d23d6ad406973f9559f3ba2d1ca01f84147d8ffc5b8445c224f98b9591801d";
const SHA512_LEN: usize = 64;
const MAX_DSSE_SIGNATURE: u32 = 100;

/// Returns the time npm's publish record entered the log. Traps on a bad Rekor signature.
/// The caller has already checked `name`, `version` and `integrity`.
pub fn verify(
    e: &Env,
    rekor_key: &soroban_sdk::BytesN<65>,
    name: &Bytes,
    version: &Bytes,
    integrity: &Bytes,
    proof: &TimeProof,
) -> Result<u64, Error> {
    let is_base64 = |c: u8| c == b'=' || decode_char(c).is_some();
    if proof.envelope_hash.len() != 64
        || !proof.envelope_hash.iter().all(|c| c.is_ascii_hexdigit())
        || proof.dsse_signature.len() > MAX_DSSE_SIGNATURE
        || !proof.dsse_signature.iter().all(is_base64)
    {
        return Err(Error::InvalidTimeProof);
    }

    let statement = publish_statement(name, version, &decode_integrity(integrity)?);
    let statement_hash = e.crypto().sha256(&statement.to_bytes(e)).to_array();
    let body = log_body(proof, &statement_hash);
    let entry = signed_entry(proof, body.as_slice());
    e.crypto().secp256r1_verify(
        rekor_key,
        &e.crypto().sha256(&entry.to_bytes(e)),
        &proof.signed_entry_timestamp,
    );
    Ok(proof.integrated_time)
}

/// The in-toto statement npm signs for every release published with provenance.
fn publish_statement(name: &Bytes, version: &Bytes, sha512: &[u8; SHA512_LEN]) -> Text<1200> {
    let mut out = Text::new();
    out.push(b"{\"_type\":\"https://in-toto.io/Statement/v0.1\",\"subject\":[{\"name\":\"pkg:npm/");
    out.push_package(name);
    out.push(b"@");
    out.push_bytes(version);
    out.push(b"\",\"digest\":{\"sha512\":\"");
    out.push_hex(sha512);
    out.push(b"\"}}],\"predicateType\":\"https://github.com/npm/attestation/tree/main/specs/publish/v0.1\",\"predicate\":{\"name\":\"");
    out.push_bytes(name);
    out.push(b"\",\"version\":\"");
    out.push_bytes(version);
    out.push(b"\",\"registry\":\"https://registry.npmjs.org\"}}");
    out
}

/// The canonical `dsse` entry body.
fn log_body(proof: &TimeProof, statement_hash: &[u8; 32]) -> Text<900> {
    let mut out = Text::new();
    out.push(b"{\"apiVersion\":\"0.0.1\",\"kind\":\"dsse\",\"spec\":{\"envelopeHash\":{\"algorithm\":\"sha256\",\"value\":\"");
    out.push_bytes(&proof.envelope_hash);
    out.push(b"\"},\"payloadHash\":{\"algorithm\":\"sha256\",\"value\":\"");
    out.push_hex(statement_hash);
    out.push(b"\"},\"signatures\":[{\"signature\":\"");
    out.push_bytes(&proof.dsse_signature);
    out.push(b"\",\"verifier\":\"");
    out.push(NPM_VERIFIER);
    out.push(b"\"}]}}");
    out
}

/// The canonical JSON covered by Rekor's signed entry timestamp.
fn signed_entry(proof: &TimeProof, body: &[u8]) -> Text<1500> {
    let mut out = Text::new();
    out.push(b"{\"body\":\"");
    out.push_base64(body);
    out.push(b"\",\"integratedTime\":");
    out.push_number(proof.integrated_time);
    out.push(b",\"logID\":\"");
    out.push(LOG_ID);
    out.push(b"\",\"logIndex\":");
    out.push_number(proof.log_index);
    out.push(b"}");
    out
}

/// Decodes `sha512-<88 base64 characters>`.
pub fn decode_integrity(integrity: &Bytes) -> Result<[u8; SHA512_LEN], Error> {
    let mut text = [0u8; INTEGRITY_LEN as usize];
    integrity.copy_into_slice(&mut text);
    let (digits, padding) = text[7..].split_at(86);
    if padding != b"==" {
        return Err(Error::InvalidIntegrity);
    }

    let mut hash = [0u8; SHA512_LEN];
    let (mut buffer, mut bits, mut len) = (0u32, 0, 0);
    for c in digits {
        buffer = (buffer << 6 | decode_char(*c).ok_or(Error::InvalidIntegrity)?) & 0xffff;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            hash[len] = (buffer >> bits) as u8;
            len += 1;
        }
    }
    Ok(hash)
}

fn decode_char(c: u8) -> Option<u32> {
    let value = match c {
        b'A'..=b'Z' => c - b'A',
        b'a'..=b'z' => c - b'a' + 26,
        b'0'..=b'9' => c - b'0' + 52,
        b'+' => 62,
        b'/' => 63,
        _ => return None,
    };
    Some(value.into())
}

/// A fixed-size text builder; the contract has no heap. Capacities above fit the longest name
/// and version that `evidence.rs` accepts.
pub struct Text<const N: usize> {
    buffer: [u8; N],
    len: usize,
}

impl<const N: usize> Text<N> {
    pub fn new() -> Self {
        Text {
            buffer: [0; N],
            len: 0,
        }
    }

    fn as_slice(&self) -> &[u8] {
        &self.buffer[..self.len]
    }

    pub fn to_bytes(&self, e: &Env) -> Bytes {
        Bytes::from_slice(e, self.as_slice())
    }

    pub fn push(&mut self, text: &[u8]) {
        self.buffer[self.len..self.len + text.len()].copy_from_slice(text);
        self.len += text.len();
    }

    pub fn push_bytes(&mut self, text: &Bytes) {
        let end = self.len + text.len() as usize;
        text.copy_into_slice(&mut self.buffer[self.len..end]);
        self.len = end;
    }

    /// A package's name as package URLs spell it.
    pub fn push_package(&mut self, name: &Bytes) {
        if name.get(0) == Some(b'@') {
            self.push(b"%40");
            self.push_bytes(&name.slice(1..));
        } else {
            self.push_bytes(name);
        }
    }

    pub fn push_hex(&mut self, data: &[u8]) {
        const DIGITS: &[u8; 16] = b"0123456789abcdef";
        for byte in data {
            self.push(&[DIGITS[(byte >> 4) as usize], DIGITS[(byte & 15) as usize]]);
        }
    }

    pub fn push_number(&mut self, mut value: u64) {
        let mut digits = [0u8; 20];
        let mut start = digits.len();
        loop {
            start -= 1;
            digits[start] = b'0' + (value % 10) as u8;
            value /= 10;
            if value == 0 {
                break;
            }
        }
        self.push(&digits[start..]);
    }

    pub fn push_base64(&mut self, data: &[u8]) {
        const DIGITS: &[u8; 64] =
            b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for chunk in data.chunks(3) {
            let byte = |i: usize| u32::from(*chunk.get(i).unwrap_or(&0));
            let group = byte(0) << 16 | byte(1) << 8 | byte(2);
            for i in 0..4 {
                let digit = DIGITS[(group >> (18 - 6 * i) & 63) as usize];
                self.push(&[if i > chunk.len() { b'=' } else { digit }]);
            }
        }
    }
}
