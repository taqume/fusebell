//! Ledger entries. Reads and writes also extend an entry's life, so an active record is never
//! archived. Two large items are exceptions, because whoever extends them pays the rent:
//!
//! - The contract's code is extended once at deployment, then from outside by `ExtendFootprintTTL`.
//!   Otherwise a random account's payment would cover months of rent for everyone.
//! - A baseline is extended by its owner's calls, not by the hunter who reads it.

use soroban_sdk::{contracttype, Address, Bytes, BytesN, Env, IntoVal, TryFromVal, Val, Vec};

use crate::types::{Claim, Config, Error, ExtraKey, ExtraLog, Release, Rule, Status};

const DAY_IN_LEDGERS: u32 = 17_280;
const LIFETIME: u32 = 60 * DAY_IN_LEDGERS;
const RENEW_BELOW: u32 = 30 * DAY_IN_LEDGERS;
/// A sealed report stays openable for at least a day, even if ledgers close faster than usual.
const SEAL_LIFETIME: u32 = 2 * DAY_IN_LEDGERS;

/// Identifies a record: `sha256(name || 0x00 || XDR(owner))`.
pub type Id = BytesN<32>;

#[contracttype]
enum Key {
    Config,
    Rule(Id),
    Baseline(Id),
    Status(Id),
    Pot(Id),
    Leaving(Id),
    Guards(Id),
    ExtraKeys(Id),
    ExtraLogs(Id),
    /// By the version's SHA-256: the network limits the size of a key.
    Release(Id, BytesN<32>),
    Claim(Id, BytesN<32>),
    Seal(BytesN<32>),
    Owed(Address),
}

fn read<T: TryFromVal<Env, Val>>(e: &Env, key: &Key) -> Option<T> {
    let value = e.storage().persistent().get(key)?;
    e.storage()
        .persistent()
        .extend_ttl(key, RENEW_BELOW, LIFETIME);
    Some(value)
}

fn write<T: IntoVal<Env, Val>>(e: &Env, key: &Key, value: &T) {
    e.storage().persistent().set(key, value);
    e.storage()
        .persistent()
        .extend_ttl(key, RENEW_BELOW, LIFETIME);
}

pub fn set_config(e: &Env, config: &Config) {
    e.storage().instance().set(&Key::Config, config);
    e.storage().instance().extend_ttl(LIFETIME, LIFETIME);
}

pub fn config(e: &Env) -> Config {
    e.storage().instance().get(&Key::Config).unwrap()
}

pub fn rule(e: &Env, id: &Id) -> Result<Rule, Error> {
    read(e, &Key::Rule(id.clone())).ok_or(Error::NotRegistered)
}

pub fn create(e: &Env, id: &Id, rule: &Rule, baseline: &Bytes) -> Result<(), Error> {
    let key = Key::Rule(id.clone());
    if e.storage().persistent().has(&key) {
        return Err(Error::AlreadyRegistered);
    }
    write(e, &key, rule);
    write(e, &Key::Baseline(id.clone()), baseline);
    set_status(e, id, &Status::default());
    Ok(())
}

pub fn baseline(e: &Env, id: &Id) -> Bytes {
    let key = Key::Baseline(id.clone());
    e.storage().persistent().get(&key).unwrap_or(Bytes::new(e))
}

pub fn extend_baseline(e: &Env, id: &Id) {
    let key = Key::Baseline(id.clone());
    e.storage()
        .persistent()
        .extend_ttl(&key, RENEW_BELOW, LIFETIME);
}

pub fn status(e: &Env, id: &Id) -> Result<Status, Error> {
    read(e, &Key::Status(id.clone())).ok_or(Error::NotRegistered)
}

pub fn set_status(e: &Env, id: &Id, status: &Status) {
    write(e, &Key::Status(id.clone()), status);
}

pub fn pot(e: &Env, id: &Id) -> i128 {
    read(e, &Key::Pot(id.clone())).unwrap_or(0)
}

pub fn set_pot(e: &Env, id: &Id, amount: i128) {
    write(e, &Key::Pot(id.clone()), &amount);
}

pub fn leaving(e: &Env, id: &Id) -> Option<u64> {
    read(e, &Key::Leaving(id.clone()))
}

pub fn set_leaving(e: &Env, id: &Id, since: Option<u64>) {
    let key = Key::Leaving(id.clone());
    match since {
        Some(time) => write(e, &key, &time),
        None => e.storage().persistent().remove(&key),
    }
}

pub fn guards(e: &Env, id: &Id) -> Vec<Address> {
    read(e, &Key::Guards(id.clone())).unwrap_or(Vec::new(e))
}

pub fn set_guards(e: &Env, id: &Id, guards: &Vec<Address>) {
    write(e, &Key::Guards(id.clone()), guards);
}

pub fn extra_keys(e: &Env, id: &Id) -> Vec<ExtraKey> {
    read(e, &Key::ExtraKeys(id.clone())).unwrap_or(Vec::new(e))
}

pub fn set_extra_keys(e: &Env, id: &Id, keys: &Vec<ExtraKey>) {
    write(e, &Key::ExtraKeys(id.clone()), keys);
}

pub fn extra_logs(e: &Env, id: &Id) -> Vec<ExtraLog> {
    read(e, &Key::ExtraLogs(id.clone())).unwrap_or(Vec::new(e))
}

pub fn set_extra_logs(e: &Env, id: &Id, logs: &Vec<ExtraLog>) {
    write(e, &Key::ExtraLogs(id.clone()), logs);
}

fn release_key(e: &Env, id: &Id, version: &Bytes) -> Key {
    Key::Release(id.clone(), e.crypto().sha256(version).to_bytes())
}

fn claim_key(e: &Env, id: &Id, version: &Bytes) -> Key {
    Key::Claim(id.clone(), e.crypto().sha256(version).to_bytes())
}

pub fn release(e: &Env, id: &Id, version: &Bytes) -> Option<Release> {
    read(e, &release_key(e, id, version))
}

pub fn set_release(e: &Env, id: &Id, version: &Bytes, release: &Release) {
    write(e, &release_key(e, id, version), release);
}

pub fn remove_release(e: &Env, id: &Id, version: &Bytes) {
    e.storage()
        .persistent()
        .remove(&release_key(e, id, version));
}

pub fn claim(e: &Env, id: &Id, version: &Bytes) -> Option<Claim> {
    read(e, &claim_key(e, id, version))
}

pub fn set_claim(e: &Env, id: &Id, version: &Bytes, claim: &Claim) {
    write(e, &claim_key(e, id, version), claim);
}

pub fn remove_claim(e: &Env, id: &Id, version: &Bytes) {
    e.storage().persistent().remove(&claim_key(e, id, version));
}

/// Money that could not be sent to `hunter`.
pub fn owed(e: &Env, hunter: &Address) -> i128 {
    read(e, &Key::Owed(hunter.clone())).unwrap_or(0)
}

pub fn set_owed(e: &Env, hunter: &Address, amount: i128) {
    let key = Key::Owed(hunter.clone());
    if amount > 0 {
        write(e, &key, &amount);
    } else {
        e.storage().persistent().remove(&key);
    }
}

/// Keeps the first seal: sealing the same hash again must not change its time. Returns whether
/// this one was new.
pub fn add_seal(e: &Env, hash: &BytesN<32>) -> bool {
    let key = Key::Seal(hash.clone());
    let store = e.storage().temporary();
    if store.has(&key) {
        return false;
    }
    store.set(&key, &(e.ledger().timestamp(), e.ledger().sequence()));
    store.extend_ttl(&key, SEAL_LIFETIME, SEAL_LIFETIME);
    true
}

/// Time and ledger of a seal.
pub fn seal(e: &Env, hash: &BytesN<32>) -> Option<(u64, u32)> {
    e.storage().temporary().get(&Key::Seal(hash.clone()))
}

pub fn remove_seal(e: &Env, hash: &BytesN<32>) {
    e.storage().temporary().remove(&Key::Seal(hash.clone()));
}
