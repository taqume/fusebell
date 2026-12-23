extern crate std;

use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use soroban_sdk::{xdr::ToXdr, Bytes, BytesN, Env};
use std::{format, string::String, vec::Vec};

use super::*;

const HOST: &[u8] = b"approve.example";
const USER_PRESENT_AND_VERIFIED: u8 = 0x05;

fn base64_url(data: &[u8]) -> String {
    const DIGITS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::new();
    let (mut buffer, mut bits) = (0u32, 0);
    for byte in data {
        buffer = buffer << 8 | u32::from(*byte);
        bits += 8;
        while bits >= 6 {
            bits -= 6;
            out.push(DIGITS[(buffer >> bits & 63) as usize] as char);
        }
    }
    if bits > 0 {
        out.push(DIGITS[(buffer << (6 - bits) & 63) as usize] as char);
    }
    out
}

/// Signs like an authenticator on `host` and asks the contract to verify it for `payload`.
fn verify(host: &[u8], flags: u8, challenge: [u8; 32], payload: [u8; 32]) -> bool {
    let e = Env::default();
    let sha256 = |data: &[u8]| e.crypto().sha256(&Bytes::from_slice(&e, data)).to_array();
    let expected = BytesN::from_array(&e, &sha256(HOST));
    let client = PasskeyVerifierClient::new(&e, &e.register(PasskeyVerifier, (expected,)));

    let client_data = format!(
        r#"{{"type":"webauthn.get","challenge":"{}","origin":"https://approve.example"}}"#,
        base64_url(&challenge)
    );
    let mut authenticator_data: Vec<u8> = sha256(host).to_vec();
    authenticator_data.extend([flags, 0, 0, 0, 1]);
    let mut signed = authenticator_data.clone();
    signed.extend(sha256(client_data.as_bytes()));

    let key = SigningKey::from_bytes(&[5; 32].into()).unwrap();
    let signature: Signature = key.sign(&signed);
    let signature = signature.normalize_s().unwrap_or(signature);
    let mut key_data =
        Bytes::from_slice(&e, key.verifying_key().to_encoded_point(false).as_bytes());
    key_data.append(&Bytes::from_slice(&e, b"credential-id"));
    let data = WebAuthnSigData {
        signature: BytesN::from_array(&e, &signature.to_bytes().into()),
        authenticator_data: Bytes::from_slice(&e, &authenticator_data),
        client_data: Bytes::from_slice(&e, client_data.as_bytes()),
    };
    let payload = Bytes::from_array(&e, &payload);
    matches!(
        client.try_verify(&payload, &key_data, &data.to_xdr(&e)),
        Ok(Ok(true))
    )
}

#[test]
fn accepts_the_approval_page_only() {
    let payload = [7; 32];
    assert!(verify(HOST, USER_PRESENT_AND_VERIFIED, payload, payload));
    assert!(!verify(
        b"evil.example",
        USER_PRESENT_AND_VERIFIED,
        payload,
        payload
    ));
}

#[test]
fn an_old_challenge_does_not_sign_a_new_payment() {
    assert!(!verify(HOST, USER_PRESENT_AND_VERIFIED, [7; 32], [8; 32]));
}

#[test]
fn needs_user_verification() {
    assert!(!verify(HOST, 0x01, [7; 32], [7; 32]));
}
