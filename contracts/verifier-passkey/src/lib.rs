#![no_std]
//! Passkey verifier bound to one approval page.
//!
//! OpenZeppelin's WebAuthn verifier leaves the relying party unchecked. Here it is fixed at
//! deployment, so a passkey signature collected by any other site is refused.

use soroban_sdk::{
    contract, contracterror, contractimpl, panic_with_error, symbol_short, xdr::FromXdr, Bytes,
    BytesN, Env, Symbol, Vec,
};
use stellar_accounts::verifiers::{
    webauthn::{self, WebAuthnSigData},
    Verifier,
};

const RP_ID_HASH: Symbol = symbol_short!("RP_HASH");
const PUBLIC_KEY_LEN: u32 = 65;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The passkey signed for a different site.
    WrongRelyingParty = 1,
    InvalidKey = 2,
    InvalidSignatureData = 3,
}

#[contract]
pub struct PasskeyVerifier;

#[contractimpl]
impl PasskeyVerifier {
    /// `rp_id_hash` is the SHA-256 of the approval page's host name.
    pub fn __constructor(e: &Env, rp_id_hash: BytesN<32>) {
        e.storage().instance().set(&RP_ID_HASH, &rp_id_hash);
    }

    pub fn rp_id_hash(e: &Env) -> BytesN<32> {
        e.storage().instance().get(&RP_ID_HASH).unwrap()
    }
}

#[contractimpl]
impl Verifier for PasskeyVerifier {
    /// A 65-byte public key, optionally followed by the credential ID.
    type KeyData = Bytes;
    /// XDR of [`WebAuthnSigData`].
    type SigData = Bytes;

    fn verify(e: &Env, hash: Bytes, key_data: Bytes, sig_data: Bytes) -> bool {
        let signature = WebAuthnSigData::from_xdr(e, &sig_data)
            .unwrap_or_else(|_| panic_with_error!(e, Error::InvalidSignatureData));
        let expected: Bytes = Self::rp_id_hash(e).into();
        if signature.authenticator_data.len() < 32
            || signature.authenticator_data.slice(..32) != expected
        {
            panic_with_error!(e, Error::WrongRelyingParty);
        }
        if key_data.len() < PUBLIC_KEY_LEN {
            panic_with_error!(e, Error::InvalidKey);
        }
        let public_key: BytesN<65> = key_data
            .slice(..PUBLIC_KEY_LEN)
            .try_into()
            .unwrap_or_else(|_| panic_with_error!(e, Error::InvalidKey));
        webauthn::verify(e, &hash, &public_key, &signature)
    }

    fn canonicalize_key(e: &Env, key_data: Bytes) -> Bytes {
        webauthn::canonicalize_key(e, &key_data)
    }

    fn batch_canonicalize_key(e: &Env, key_data: Vec<Bytes>) -> Vec<Bytes> {
        webauthn::batch_canonicalize_key(e, &key_data)
    }
}

#[cfg(test)]
mod tests;
