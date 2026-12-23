//! Ledger entries, one set per smart account and context rule.

use soroban_sdk::{
    contracttype, panic_with_error, Address, Bytes, BytesN, Env, IntoVal, TryFromVal, Val, Vec,
};

use crate::Error;

const DAY_IN_LEDGERS: u32 = 17_280;
const LIFETIME: u32 = 60 * DAY_IN_LEDGERS;
const RENEW_BELOW: u32 = 30 * DAY_IN_LEDGERS;

/// Smart account and context rule ID.
pub type Rule = (Address, u32);

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WatchedPackage {
    pub name: Bytes,
    /// Whose record to trust for this package.
    pub owner: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Settings {
    pub registry: Address,
    pub packages: Vec<WatchedPackage>,
    pub token: Address,
    /// `sha256(XDR(MuxedAddress))` of each saved recipient.
    pub recipients: Vec<BytesN<32>>,
    /// What one device may send to new recipients per day.
    pub daily_limit: i128,
    /// Seconds a larger payment waits in the queue.
    pub queue_delay: u64,
}

/// The incidents the owner knew about when installing or last renewing.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Seen {
    pub incidents: u32,
    pub at: u64,
}

#[contracttype]
enum Key {
    Settings(Address, u32),
    Seen(Address, u32),
    Spending(Address, u32),
    Queued(Address, u32, BytesN<32>, i128),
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

/// Extends the contract's own code once, at the deployer's cost. Later extensions come from
/// outside, so no account pays everyone's rent with a payment.
pub fn extend_code(e: &Env) {
    e.storage().instance().extend_ttl(LIFETIME, LIFETIME);
}

pub fn is_installed(e: &Env, rule: &Rule) -> bool {
    e.storage()
        .persistent()
        .has(&Key::Settings(rule.0.clone(), rule.1))
}

pub fn settings(e: &Env, rule: &Rule) -> Settings {
    read(e, &Key::Settings(rule.0.clone(), rule.1))
        .unwrap_or_else(|| panic_with_error!(e, Error::NotInstalled))
}

pub fn set_settings(e: &Env, rule: &Rule, settings: &Settings) {
    write(e, &Key::Settings(rule.0.clone(), rule.1), settings);
}

pub fn seen(e: &Env, rule: &Rule) -> Seen {
    read(e, &Key::Seen(rule.0.clone(), rule.1))
        .unwrap_or_else(|| panic_with_error!(e, Error::NotInstalled))
}

pub fn set_seen(e: &Env, rule: &Rule, incidents: u32) {
    let at = e.ledger().timestamp();
    write(
        e,
        &Key::Seen(rule.0.clone(), rule.1),
        &Seen { incidents, at },
    );
}

/// Start of the current day and the amount spent in it.
pub fn spending(e: &Env, rule: &Rule) -> Option<(u64, i128)> {
    read(e, &Key::Spending(rule.0.clone(), rule.1))
}

pub fn set_spending(e: &Env, rule: &Rule, day_start: u64, spent: i128) {
    write(
        e,
        &Key::Spending(rule.0.clone(), rule.1),
        &(day_start, spent),
    );
}

/// When this payment was queued.
pub fn queued(e: &Env, rule: &Rule, to: &BytesN<32>, amount: i128) -> Option<u64> {
    read(e, &queue_key(rule, to, amount))
}

pub fn set_queued(e: &Env, rule: &Rule, to: &BytesN<32>, amount: i128, at: u64) {
    write(e, &queue_key(rule, to, amount), &at);
}

pub fn remove_queued(e: &Env, rule: &Rule, to: &BytesN<32>, amount: i128) {
    e.storage()
        .persistent()
        .remove(&queue_key(rule, to, amount));
}

/// Queued payments stay behind but are void: a new installation is always newer than them.
pub fn remove_all(e: &Env, rule: &Rule) {
    let store = e.storage().persistent();
    store.remove(&Key::Settings(rule.0.clone(), rule.1));
    store.remove(&Key::Seen(rule.0.clone(), rule.1));
    store.remove(&Key::Spending(rule.0.clone(), rule.1));
}

fn queue_key(rule: &Rule, to: &BytesN<32>, amount: i128) -> Key {
    Key::Queued(rule.0.clone(), rule.1, to.clone(), amount)
}
