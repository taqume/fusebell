use super::std::{format, string::String, vec::Vec as StdVec};
use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger},
    token::{StellarAssetClient, TokenClient},
    xdr::ToXdr,
    Address, Bytes, BytesN, Env,
};

use crate::{evidence, storage, BuildProof, Error, Registry, RegistryClient, Release, TimeProof};

pub const LAG: u64 = 900;
pub const WINDOW: u64 = 1800;
pub const FEE: i128 = 50;
pub const DAY: u64 = 86_400;
/// 22 December 2026, later than every build record in the test data.
pub const NOW: u64 = 1_798_000_000;
/// How old a certificate may be, unless a test is about that.
pub const CERTIFICATE_AGE: u64 = 3_650 * DAY;
/// What a refutation pays. The other half of the deposit joins the bounty.
pub const HALF: i128 = FEE / 2;
pub const OWNER: &str = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
pub const OTHER_OWNER: &str = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
/// npm's and Rekor's production keys.
const NPM_KEY: &str = "0463a61aed6fbeeda50fcef313adecc7e98731ddcf8738a60270d1b26c9652089abf7dded06bcbae00ab5d224510b5088428446102613994c30984ff0e90339ada";
const REKOR_KEY: &str = "04d86d98fb6b5a6dd4d5e41706881231d1af5f005c2b9016e62d21ad92ce0bdea5fac98634cee7c19e10bc52bfe2cb9e468563fff40fdb6362e10b7d0cf7e458b7";

/// A release npm really signed.
#[derive(Clone, Copy)]
pub struct Signed {
    pub name: &'static str,
    pub version: &'static str,
    pub integrity: &'static str,
    pub signature: [u8; 64],
}

/// Releases published through hijacked accounts between 2024 and 2026.
pub fn hijacked() -> StdVec<Signed> {
    include_str!("../../testdata/hijacked_releases.tsv")
        .lines()
        .map(parse_signed)
        .collect()
}

pub fn axios() -> Signed {
    let is_axios = |s: &Signed| s.name == "axios" && s.version == "1.14.1";
    hijacked().into_iter().find(is_axios).unwrap()
}

/// Healthy releases together with their Rekor entries.
pub fn healthy() -> StdVec<(Signed, StdVec<&'static str>)> {
    include_str!("../../testdata/publish_records.tsv")
        .lines()
        .map(|line| (parse_signed(line), line.split('\t').skip(4).collect()))
        .collect()
}

/// Healthy releases with their repository's number and build record.
pub fn builds() -> StdVec<(Signed, StdVec<&'static str>)> {
    include_str!("../../testdata/build_records.tsv")
        .lines()
        .map(|line| (parse_signed(line), line.split('\t').skip(4).collect()))
        .collect()
}

/// The repository that builds a package. axios has the number 23088740.
pub fn repository(name: &str) -> &'static str {
    let known = builds().into_iter().find(|(s, _)| s.name == name);
    known.map_or("23088740", |(_, record)| record[0])
}

pub fn build_proof(e: &Env, fields: &[&str]) -> BuildProof {
    let long = |text: &str| {
        let byte = |i| u8::from_str_radix(&text[i..i + 2], 16).unwrap();
        let data: StdVec<u8> = (0..text.len()).step_by(2).map(byte).collect();
        Bytes::from_slice(e, &data)
    };
    BuildProof {
        certificate: long(fields[1]),
        log: 0,
        logged_at: fields[2].parse().unwrap(),
        log_signature: BytesN::from_array(e, &hex(fields[3])),
        statement: long(fields[4]),
        signature: BytesN::from_array(e, &hex(fields[5])),
    }
}

fn parse_signed(line: &'static str) -> Signed {
    let mut fields = line.split('\t');
    let mut next = || fields.next().unwrap();
    Signed {
        name: next(),
        version: next(),
        integrity: next(),
        signature: hex(next()),
    }
}

pub fn time_proof(e: &Env, fields: &[&str]) -> TimeProof {
    TimeProof {
        envelope_hash: bytes(e, fields[0]),
        dsse_signature: bytes(e, fields[1]),
        integrated_time: fields[2].parse().unwrap(),
        log_index: fields[3].parse().unwrap(),
        signed_entry_timestamp: BytesN::from_array(e, &hex(fields[4])),
    }
}

pub fn hex<const N: usize>(text: &str) -> [u8; N] {
    assert_eq!(text.len(), 2 * N);
    core::array::from_fn(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap())
}

pub fn bytes(e: &Env, text: &str) -> Bytes {
    Bytes::from_slice(e, text.as_bytes())
}

pub fn baseline(e: &Env, versions: &[&str]) -> Bytes {
    let digest = |v: &&str| -> [u8; 16] {
        let hash = e.crypto().sha256(&bytes(e, v)).to_array();
        hash[..16].try_into().unwrap()
    };
    let mut digests: StdVec<_> = versions.iter().map(digest).collect();
    digests.sort();
    let mut out = Bytes::new(e);
    for d in digests {
        out.extend_from_array(&d);
    }
    out
}

/// A well-formed integrity string for releases signed by the test key.
pub fn integrity(letter: char) -> String {
    let body: String = core::iter::repeat_n(letter, 85).collect();
    format!("sha512-{body}A==")
}

/// Stands in for npm where a test needs releases that do not exist.
pub struct FakeNpm(SigningKey);

impl FakeNpm {
    pub fn new(seed: u8) -> Self {
        FakeNpm(SigningKey::from_bytes(&[seed; 32].into()).unwrap())
    }

    pub fn public_key(&self) -> [u8; 65] {
        let point = self.0.verifying_key().to_encoded_point(false);
        point.as_bytes().try_into().unwrap()
    }

    pub fn sign(&self, name: &str, version: &str, integrity: &str) -> [u8; 64] {
        let message = format!("{name}@{version}:{integrity}");
        let signature: Signature = self.0.sign(message.as_bytes());
        let low_s = signature.normalize_s().unwrap_or(signature);
        low_s.to_bytes().into()
    }
}

pub struct Setup {
    pub e: Env,
    pub address: Address,
    pub token: Address,
    pub hunter: Address,
}

impl Setup {
    /// A registry that trusts npm's production key.
    pub fn real() -> Self {
        Self::with_key(hex(NPM_KEY))
    }

    pub fn with_key(npm_key: [u8; 65]) -> Self {
        Self::deploy(Env::default(), npm_key)
    }

    /// Like `real`, but it takes no certificate older than `seconds`.
    pub fn with_certificate_age(seconds: u64) -> Self {
        Self::deploy_with(Env::default(), hex(NPM_KEY), seconds)
    }

    /// Deploys into an environment whose ledger settings the test has changed.
    pub fn real_in(e: &Env) -> Self {
        Self::deploy(e.clone(), hex(NPM_KEY))
    }

    pub fn deploy(e: Env, npm_key: [u8; 65]) -> Self {
        Self::deploy_with(e, npm_key, CERTIFICATE_AGE)
    }

    fn deploy_with(e: Env, npm_key: [u8; 65], certificate_age: u64) -> Self {
        e.mock_all_auths();
        e.ledger().set_timestamp(NOW);
        // Large baselines cost more to build than a single transaction allows in tests.
        e.cost_estimate().budget().reset_unlimited();
        let issuer = Address::generate(&e);
        let asset = e.register_stellar_asset_contract_v2(issuer);
        asset.issuer().set_flag(IssuerFlags::RevocableFlag);
        let token = asset.address();
        let args = (
            BytesN::from_array(&e, &npm_key),
            BytesN::from_array(&e, &hex::<65>(REKOR_KEY)),
            token.clone(),
            LAG,
            WINDOW,
            certificate_age,
        );
        let address = e.register(Registry, args);
        let hunter = Address::generate(&e);
        let setup = Setup {
            e,
            address,
            token,
            hunter,
        };
        setup.mint(&setup.hunter, 1000);
        setup
    }

    pub fn client(&self) -> RegistryClient<'_> {
        RegistryClient::new(&self.e, &self.address)
    }

    pub fn b(&self, text: &str) -> Bytes {
        bytes(&self.e, text)
    }

    pub fn mint(&self, to: &Address, amount: i128) {
        StellarAssetClient::new(&self.e, &self.token).mint(to, &amount);
    }

    /// A frozen account cannot receive anything, like one whose balance is full.
    pub fn freeze(&self, account: &Address, frozen: bool) {
        StellarAssetClient::new(&self.e, &self.token).set_authorized(account, &!frozen);
    }

    pub fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.e, &self.token).balance(of)
    }

    pub fn advance(&self, seconds: u64) {
        self.e.ledger().with_mut(|l| {
            l.timestamp += seconds;
            l.sequence_number += 1;
        });
    }

    pub fn pot(&self, name: &str, owner: &Address) -> i128 {
        self.client().record(&self.b(name), owner).pot
    }

    pub fn state(&self, name: &str, owner: &Address) -> (u32, bool, bool) {
        self.client().state(&self.b(name), owner)
    }

    /// Rule A record for a package signed by `npm`, with a funded bounty.
    pub fn claim(&self, npm: &FakeNpm, name: &str, owner: &str, versions: &[&str]) -> Address {
        let version = format!("0.0.0-guard.{owner}");
        let integrity = integrity('g');
        self.client().claim(
            &self.b(name),
            &self.b(&version),
            &self.b(&integrity),
            &BytesN::from_array(&self.e, &npm.sign(name, &version, &integrity)),
            &baseline(&self.e, versions),
            &FEE,
        );
        let owner = Address::from_str(&self.e, owner);
        self.endow(name, &owner);
        owner
    }

    /// Puts 500 in the pot. A `G...` owner has no trustline here, so `fund` cannot be used.
    pub fn endow(&self, name: &str, owner: &Address) {
        self.mint(&self.address, 500);
        self.e.as_contract(&self.address, || {
            let id = evidence::record_id(&self.e, &self.b(name), owner);
            storage::set_pot(&self.e, &id, 500);
        });
    }

    /// Rule B record with a funded bounty.
    pub fn watch(&self, name: &str, versions: &[&str]) -> Address {
        self.watch_built_by(repository(name), name, versions)
    }

    pub fn watch_built_by(&self, repository: &str, name: &str, versions: &[&str]) -> Address {
        self.watch_for(FEE, repository, name, versions)
    }

    pub fn watch_for(&self, fee: i128, repository: &str, name: &str, versions: &[&str]) -> Address {
        let owner = Address::generate(&self.e);
        let known = baseline(&self.e, versions);
        self.client().watch(
            &self.b(name),
            &owner,
            &self.b(repository),
            &known,
            &fee,
            &WINDOW,
        );
        self.mint(&owner, 1000);
        self.client().fund(&self.b(name), &owner, &500);
        owner
    }

    pub fn seal(&self, s: &Signed, owner: &Address, hunter: &Address, salt: u8) {
        let mut data = self.b(s.name);
        data.append(&self.b(s.version));
        data.extend_from_array(&s.signature);
        data.append(&owner.to_xdr(&self.e));
        data.append(&hunter.to_xdr(&self.e));
        data.extend_from_array(&[salt; 32]);
        self.client()
            .seal(&self.e.crypto().sha256(&data).to_bytes());
    }

    pub fn report(
        &self,
        s: &Signed,
        owner: &Address,
        hunter: &Address,
        salt: u8,
        key_index: u32,
        proof: Option<TimeProof>,
    ) -> Result<i128, Failure> {
        let result = self.client().try_report(
            &self.b(s.name),
            owner,
            &self.b(s.version),
            &self.b(s.integrity),
            &BytesN::from_array(&self.e, &s.signature),
            hunter,
            &BytesN::from_array(&self.e, &[salt; 32]),
            &key_index,
            &proof,
        );
        flatten(result)
    }

    pub fn seal_and_report(&self, s: &Signed, owner: &Address, salt: u8) -> Result<i128, Failure> {
        self.seal(s, owner, &self.hunter, salt);
        self.advance(5);
        self.report(s, owner, &self.hunter, salt, 0, None)
    }

    pub fn accuse(&self, s: &Signed, owner: &Address, salt: u8) -> Result<(), Failure> {
        self.seal(s, owner, &self.hunter, salt);
        self.advance(5);
        self.accuse_as(s, owner, &self.hunter, salt)
    }

    /// Opens a seal that is already there.
    pub fn accuse_as(
        &self,
        s: &Signed,
        owner: &Address,
        hunter: &Address,
        salt: u8,
    ) -> Result<(), Failure> {
        let result = self.client().try_accuse(
            &self.b(s.name),
            owner,
            &self.b(s.version),
            &self.b(s.integrity),
            &BytesN::from_array(&self.e, &s.signature),
            hunter,
            &BytesN::from_array(&self.e, &[salt; 32]),
            &0,
        );
        flatten(result)
    }

    pub fn refute(
        &self,
        s: &Signed,
        owner: &Address,
        proof: &[&str],
        to: &Address,
    ) -> Result<i128, Failure> {
        self.refute_with(s, owner, &build_proof(&self.e, proof), to)
    }

    pub fn refute_with(
        &self,
        s: &Signed,
        owner: &Address,
        proof: &BuildProof,
        to: &Address,
    ) -> Result<i128, Failure> {
        let (name, version) = (self.b(s.name), self.b(s.version));
        flatten(self.client().try_refute(&name, owner, &version, proof, to))
    }

    pub fn record_build(
        &self,
        s: &Signed,
        owner: &Address,
        proof: &BuildProof,
    ) -> Result<(), Failure> {
        let (name, version) = (self.b(s.name), self.b(s.version));
        let result =
            self.client()
                .try_record_build(&name, owner, &version, &self.b(s.integrity), proof);
        flatten(result)
    }

    pub fn release_of(&self, s: &Signed, owner: &Address) -> Option<Release> {
        self.client()
            .release_of(&self.b(s.name), owner, &self.b(s.version))
    }

    pub fn settle(&self, s: &Signed, owner: &Address) -> Result<i128, Failure> {
        let (name, version) = (self.b(s.name), self.b(s.version));
        flatten(self.client().try_settle(&name, owner, &version))
    }
}

/// A contract error, or a trap raised by the host such as a failed signature check.
#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
    Contract(Error),
    Trap,
}

type Call<T, C, H> = Result<Result<T, C>, Result<Error, H>>;

pub fn flatten<T, C: core::fmt::Debug, H>(result: Call<T, C, H>) -> Result<T, Failure> {
    match result {
        Ok(value) => Ok(value.unwrap()),
        Err(Ok(error)) => Err(Failure::Contract(error)),
        Err(Err(_)) => Err(Failure::Trap),
    }
}

pub fn fails<T>(error: Error) -> Result<T, Failure> {
    Err(Failure::Contract(error))
}

/// Builds a release signed by the test key. Leaks its strings, which is fine in a test.
pub fn fake_release(npm: &FakeNpm, name: &'static str, version: &str, letter: char) -> Signed {
    let integrity = integrity(letter);
    Signed {
        name,
        signature: npm.sign(name, version, &integrity),
        version: String::from(version).leak(),
        integrity: integrity.leak(),
    }
}
