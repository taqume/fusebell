#![no_std]
//! Fusebell policy for OpenZeppelin smart accounts.
//!
//! Two verified signers may do anything. One signer may pay saved recipients, spend a daily
//! limit on new ones, and queue larger payments. The registry is read during the payment itself:
//! an incident or an open claim closes every single-signer path except saved recipients.

use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contractclient, contracterror, contractevent, contractimpl, panic_with_error,
    symbol_short,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, MuxedAddress, Symbol, TryFromVal, Val, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, Signer},
};

mod storage;

pub use storage::{Settings, WatchedPackage};

/// A longer wait would be a loss of the money, not a protection.
const MAX_QUEUE_DELAY: u64 = 30 * DAY;
const DAY: u64 = 86_400;
const MAX_PACKAGES: u32 = 8;
const MAX_RECIPIENTS: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    AlreadyInstalled = 1,
    NotInstalled = 2,
    InvalidSettings = 3,
    /// The account needs two signers, or nobody could unlock it after an incident.
    TwoSignersRequired = 4,
    /// Only two devices together may do this.
    SecondDeviceRequired = 5,
    /// A watched package had an incident since the account was last renewed.
    Incident = 6,
    /// A claim against a watched package is still open.
    Caution = 7,
    /// Over the daily limit, and no matching payment has waited long enough in the queue.
    NotQueued = 8,
    /// The team has not closed the incident yet.
    IncidentOpen = 9,
    TooManyRecipients = 10,
    NotFound = 11,
}

#[contractclient(name = "RegistryClient")]
pub trait RegistryInterface {
    /// `(incident count, incident open, claim pending)`
    fn state(e: Env, name: Bytes, owner: Address) -> (u32, bool, bool);
}

#[contractevent]
pub struct Queued {
    #[topic]
    pub account: Address,
    pub rule_id: u32,
    pub to: MuxedAddress,
    pub amount: i128,
    pub ready_at: u64,
}

#[contractevent]
pub struct Cancelled {
    #[topic]
    pub account: Address,
    pub rule_id: u32,
    pub to: MuxedAddress,
    pub amount: i128,
}

#[contractevent]
pub struct Renewed {
    #[topic]
    pub account: Address,
    pub rule_id: u32,
    pub incidents: u32,
}

#[contract]
pub struct FusebellPolicy;

#[contractimpl]
impl Policy for FusebellPolicy {
    type AccountParams = Settings;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        let rule = (smart_account, context_rule.id);
        let settings = storage::settings(e, &rule);
        if authenticated_signers.len() >= 2 {
            return;
        }
        if authenticated_signers.is_empty() {
            panic_with_error!(e, Error::SecondDeviceRequired);
        }
        let Context::Contract(call) = context else {
            panic_with_error!(e, Error::SecondDeviceRequired);
        };
        // Everything not listed here needs two devices: allowances, signer or policy changes,
        // saving recipients, swaps and every other call.
        if is_queue_call(e, &call, &rule) {
            return;
        }
        let Some((to, amount)) = transfer_details(e, &call, &settings.token) else {
            panic_with_error!(e, Error::SecondDeviceRequired);
        };
        if !settings.recipients.contains(&to) {
            allow_new_recipient(e, &rule, &settings, to, amount);
        }
    }

    fn install(
        e: &Env,
        install_params: Settings,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        let settings = install_params;
        let rule = (smart_account, context_rule.id);
        if storage::is_installed(e, &rule) {
            panic_with_error!(e, Error::AlreadyInstalled);
        }
        if context_rule.signers.len() < 2 {
            panic_with_error!(e, Error::TwoSignersRequired);
        }
        if settings.packages.is_empty()
            || settings.packages.len() > MAX_PACKAGES
            || settings.recipients.len() > MAX_RECIPIENTS
            || settings.daily_limit < 0
            || !(1..=MAX_QUEUE_DELAY).contains(&settings.queue_delay)
        {
            panic_with_error!(e, Error::InvalidSettings);
        }
        // Also proves that every watched record exists.
        let watched = watched_state(e, &settings);
        storage::set_settings(e, &rule, &settings);
        storage::set_seen(e, &rule, watched.incidents);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        let rule = (smart_account, context_rule.id);
        storage::settings(e, &rule);
        storage::remove_all(e, &rule);
    }
}

/// These run through the account's `execute`, because a direct call would re-enter the policy.
/// `enforce` lets one device reach `queue` only.
#[contractimpl]
impl FusebellPolicy {
    pub fn __constructor(e: Env) {
        storage::extend_code(&e);
    }

    /// Announces a payment above the daily limit. It may go out after `queue_delay` seconds
    /// unless an incident happens first.
    pub fn queue(e: Env, account: Address, rule_id: u32, to: MuxedAddress, amount: i128) {
        account.require_auth();
        if amount <= 0 {
            panic_with_error!(&e, Error::InvalidSettings);
        }
        let rule = (account.clone(), rule_id);
        let settings = storage::settings(&e, &rule);
        let now = e.ledger().timestamp();
        storage::set_queued(&e, &rule, &recipient_id(&e, &to), amount, now);
        Queued {
            account,
            rule_id,
            to,
            amount,
            ready_at: now + settings.queue_delay,
        }
        .publish(&e);
    }

    pub fn cancel(e: Env, account: Address, rule_id: u32, to: MuxedAddress, amount: i128) {
        account.require_auth();
        let rule = (account.clone(), rule_id);
        let recipient = recipient_id(&e, &to);
        if storage::queued(&e, &rule, &recipient, amount).is_none() {
            panic_with_error!(&e, Error::NotFound);
        }
        storage::remove_queued(&e, &rule, &recipient, amount);
        Cancelled {
            account,
            rule_id,
            to,
            amount,
        }
        .publish(&e);
    }

    /// Unlocks the account once every incident is closed. Payments queued earlier become void.
    pub fn renew(e: Env, account: Address, rule_id: u32) {
        account.require_auth();
        let rule = (account.clone(), rule_id);
        let watched = watched_state(&e, &storage::settings(&e, &rule));
        if watched.open {
            panic_with_error!(&e, Error::IncidentOpen);
        }
        storage::set_seen(&e, &rule, watched.incidents);
        Renewed {
            account,
            rule_id,
            incidents: watched.incidents,
        }
        .publish(&e);
    }

    pub fn save_recipient(e: Env, account: Address, rule_id: u32, to: MuxedAddress) {
        account.require_auth();
        let rule = (account, rule_id);
        let mut settings = storage::settings(&e, &rule);
        let recipient = recipient_id(&e, &to);
        if settings.recipients.contains(&recipient) {
            return;
        }
        if settings.recipients.len() >= MAX_RECIPIENTS {
            panic_with_error!(&e, Error::TooManyRecipients);
        }
        settings.recipients.push_back(recipient);
        storage::set_settings(&e, &rule, &settings);
    }

    pub fn remove_recipient(e: Env, account: Address, rule_id: u32, to: MuxedAddress) {
        account.require_auth();
        let rule = (account, rule_id);
        let mut settings = storage::settings(&e, &rule);
        let recipient = recipient_id(&e, &to);
        if !settings.recipients.contains(&recipient) {
            panic_with_error!(&e, Error::NotFound);
        }
        // An installation may have listed the same recipient twice.
        while let Some(index) = settings.recipients.first_index_of(&recipient) {
            settings.recipients.remove(index);
        }
        storage::set_settings(&e, &rule, &settings);
    }

    pub fn set_limit(e: Env, account: Address, rule_id: u32, daily_limit: i128) {
        account.require_auth();
        if daily_limit < 0 {
            panic_with_error!(&e, Error::InvalidSettings);
        }
        let rule = (account, rule_id);
        let mut settings = storage::settings(&e, &rule);
        settings.daily_limit = daily_limit;
        storage::set_settings(&e, &rule, &settings);
    }

    pub fn settings(e: Env, account: Address, rule_id: u32) -> Settings {
        storage::settings(&e, &(account, rule_id))
    }
}

/// Identifies a recipient by the whole address. Exchanges share one address and tell customers
/// apart by number, so another number is another recipient.
fn recipient_id(e: &Env, to: &MuxedAddress) -> BytesN<32> {
    e.crypto().sha256(&to.to_xdr(e)).to_bytes()
}

/// Whether the call is `account.execute(policy, "queue", [account, rule, ...])`. A device of one
/// rule must not touch the queue of another.
fn is_queue_call(e: &Env, call: &ContractContext, rule: &storage::Rule) -> bool {
    let (account, rule_id) = rule;
    let order: Vec<Val> = argument(e, call, 2).unwrap_or(Vec::new(e));
    let names_own_rule = order
        .get(1)
        .is_some_and(|id| u32::try_from_val(e, &id) == Ok(*rule_id));
    names_own_rule
        && call.contract == *account
        && call.fn_name == symbol_short!("execute")
        && argument(e, call, 0) == Some(e.current_contract_address())
        && argument(e, call, 1) == Some(symbol_short!("queue"))
}

/// Recipient and amount, if the call is `token.transfer(from, to, amount)`.
fn transfer_details(
    e: &Env,
    call: &ContractContext,
    token: &Address,
) -> Option<(BytesN<32>, i128)> {
    if call.contract != *token || call.fn_name != Symbol::new(e, "transfer") {
        return None;
    }
    let to: MuxedAddress = argument(e, call, 1)?;
    Some((recipient_id(e, &to), argument(e, call, 2)?))
}

fn argument<T: TryFromVal<Env, Val>>(e: &Env, call: &ContractContext, index: u32) -> Option<T> {
    T::try_from_val(e, &call.args.get(index)?).ok()
}

/// One device paying someone new: refused during an incident or claim, then limited per day,
/// then only through the queue.
fn allow_new_recipient(
    e: &Env,
    rule: &storage::Rule,
    settings: &Settings,
    to: BytesN<32>,
    amount: i128,
) {
    let watched = watched_state(e, settings);
    let seen = storage::seen(e, rule);
    // The lock outlives the incident. A stolen key stays stolen until its owner renews. An account
    // created during an incident has seen it already, but has to wait for its end.
    if watched.open || watched.incidents > seen.incidents {
        panic_with_error!(e, Error::Incident);
    }
    if watched.claim_pending {
        panic_with_error!(e, Error::Caution);
    }

    let now = e.ledger().timestamp();
    let (mut day_start, mut spent) = storage::spending(e, rule).unwrap_or((now, 0));
    if now - day_start >= DAY {
        (day_start, spent) = (now, 0);
    }
    if amount >= 0 && amount <= settings.daily_limit - spent {
        storage::set_spending(e, rule, day_start, spent + amount);
        return;
    }

    let ready = storage::queued(e, rule, &to, amount)
        .is_some_and(|at| at > seen.at && now >= at + settings.queue_delay);
    if !ready {
        panic_with_error!(e, Error::NotQueued);
    }
    storage::remove_queued(e, rule, &to, amount);
}

struct WatchedState {
    incidents: u32,
    open: bool,
    claim_pending: bool,
}

/// Sums up every watched package. Counts never fall, so a higher sum means a new incident.
fn watched_state(e: &Env, settings: &Settings) -> WatchedState {
    let registry = RegistryClient::new(e, &settings.registry);
    let mut total = WatchedState {
        incidents: 0,
        open: false,
        claim_pending: false,
    };
    for package in settings.packages.iter() {
        let (count, open, pending) = registry.state(&package.name, &package.owner);
        total.incidents += count;
        total.open |= open;
        total.claim_pending |= pending;
    }
    total
}

#[cfg(test)]
mod tests;
