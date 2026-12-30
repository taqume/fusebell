#![no_std]
//! Fusebell policy for OpenZeppelin smart accounts.
//!
//! Two verified signers may do almost anything. One signer may pay saved recipients, spend a daily
//! limit on new ones, and queue larger payments or cancel them. The registry is read during the payment itself:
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

pub use storage::{Recipient, Settings, WatchedPackage};

/// A longer wait would be a loss of the money, not a protection.
const MAX_QUEUE_DELAY: u64 = 30 * DAY;
const DAY: u64 = 86_400;
const HOUR: u64 = 3_600;
/// How long a payment may still go out once it is ready. A forgotten one is a gift to a thief.
const QUEUE_TIME: u64 = 3 * DAY;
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
    /// The renewal was signed for another number of incidents.
    IncidentsChanged = 12,
    /// Without the policy the account asks for every signer, so all of them have to be there.
    AllSignersRequired = 13,
    /// Only the account itself uninstalls, when a rule drops the policy.
    NotThroughTheAccount = 14,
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
            if let Context::Contract(call) = &context {
                if is_uninstall(e, call, &rule.0) {
                    panic_with_error!(e, Error::NotThroughTheAccount);
                }
                keep_usable(e, call, &rule, &authenticated_signers, &context_rule);
                if let Some((to, amount)) = transfer_details(e, call, &settings.token) {
                    storage::remove_queued(e, &rule, &recipient_id(e, &to), amount);
                }
            }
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
        let queued = recipient_id(e, &to);
        if settings.recipients.contains(Recipient::from(&to)) {
            storage::remove_queued(e, &rule, &queued, amount);
        } else {
            allow_new_recipient(e, &rule, &settings, queued, amount);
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
        if !valid_packages(&settings.packages)
            || settings.recipients.len() > MAX_RECIPIENTS
            || settings.daily_limit < 0
            || !(1..=MAX_QUEUE_DELAY).contains(&settings.queue_delay)
        {
            panic_with_error!(e, Error::InvalidSettings);
        }
        // Also proves that every watched record exists.
        let watched = watched_state(e, &settings);
        storage::set_settings(e, &rule, &settings);
        storage::set_seen(e, &rule, watched.incidents, watched.open);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        let rule = (smart_account, context_rule.id);
        storage::settings(e, &rule);
        storage::remove_all(e, &rule);
    }
}

/// These run through the account's `execute`, because a direct call would re-enter the policy.
/// `enforce` lets one device reach `queue` and `cancel` only.
#[contractimpl]
impl FusebellPolicy {
    pub fn __constructor(e: Env) {
        storage::extend_code(&e);
    }

    /// Announces a payment above the daily limit. It may go out after `queue_delay` seconds, for
    /// three days, unless an incident happens first. Announcing it again changes nothing.
    pub fn queue(e: Env, account: Address, rule_id: u32, to: MuxedAddress, amount: i128) {
        account.require_auth();
        if amount <= 0 {
            panic_with_error!(&e, Error::InvalidSettings);
        }
        let rule = (account.clone(), rule_id);
        let settings = storage::settings(&e, &rule);
        let seen = check_quiet(&e, &rule, &settings);
        let now = e.ledger().timestamp();
        let recipient = recipient_id(&e, &to);
        let waiting = storage::queued(&e, &rule, &recipient, amount);
        if waiting.is_some_and(|at| at > seen.at && now < at + settings.queue_delay + QUEUE_TIME) {
            return;
        }
        storage::set_queued(&e, &rule, &recipient, amount, now);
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

    /// Unlocks the account once every incident is closed. `incidents` is the number the owner saw,
    /// so an approval from a quiet day cannot end a later lock. Payments queued earlier become
    /// void.
    pub fn renew(e: Env, account: Address, rule_id: u32, incidents: u32) {
        account.require_auth();
        let rule = (account.clone(), rule_id);
        let watched = watched_state(&e, &storage::settings(&e, &rule));
        if watched.open {
            panic_with_error!(&e, Error::IncidentOpen);
        }
        if watched.incidents != incidents {
            panic_with_error!(&e, Error::IncidentsChanged);
        }
        storage::set_seen(&e, &rule, incidents, false);
        Renewed {
            account,
            rule_id,
            incidents,
        }
        .publish(&e);
    }

    /// Follows other packages, or the same ones in another registry. Refused while the account is
    /// locked, or while an old or new package has an open incident. Payments queued earlier become
    /// void.
    pub fn set_packages(
        e: Env,
        account: Address,
        rule_id: u32,
        registry: Address,
        packages: Vec<WatchedPackage>,
    ) {
        account.require_auth();
        let rule = (account, rule_id);
        let mut settings = storage::settings(&e, &rule);
        check_unlocked(&e, &rule, &watched_state(&e, &settings));
        if !valid_packages(&packages) {
            panic_with_error!(&e, Error::InvalidSettings);
        }
        settings.registry = registry;
        settings.packages = packages;
        let watched = watched_state(&e, &settings);
        if watched.open {
            panic_with_error!(&e, Error::IncidentOpen);
        }
        storage::set_settings(&e, &rule, &settings);
        storage::set_seen(&e, &rule, watched.incidents, false);
    }

    pub fn save_recipient(e: Env, account: Address, rule_id: u32, to: MuxedAddress) {
        account.require_auth();
        let rule = (account, rule_id);
        let mut settings = storage::settings(&e, &rule);
        let recipient = Recipient::from(&to);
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
        let recipient = Recipient::from(&to);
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

/// Names a recipient in the key of a queued payment.
fn recipient_id(e: &Env, to: &MuxedAddress) -> BytesN<32> {
    e.crypto().sha256(&to.to_xdr(e)).to_bytes()
}

/// Whether the call is `account.execute(policy, "queue", [account, rule, ...])` or the same with
/// `cancel`. A device of one rule must not touch the queue of another. A thief with one device
/// could cancel the owner's payments, which delays them. Without it, an owner whose other device
/// was stolen could not stop the thief's.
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
        && [symbol_short!("queue"), symbol_short!("cancel")]
            .iter()
            .any(|name| argument(e, call, 1).as_ref() == Some(name))
}

/// Whether the call asks this contract to delete an account's settings, directly or through
/// `account.execute`. The rule would keep the policy, and without settings it refuses every call.
/// When a rule drops the policy, the account calls `uninstall` by itself, which never comes here.
fn is_uninstall(e: &Env, call: &ContractContext, account: &Address) -> bool {
    let name = Symbol::new(e, "uninstall");
    let policy = e.current_contract_address();
    if call.contract == policy {
        return call.fn_name == name;
    }
    call.contract == *account
        && call.fn_name == symbol_short!("execute")
        && argument(e, call, 0) == Some(policy)
        && argument(e, call, 1) == Some(name)
}

/// Recipient and amount, if the call is `token.transfer(from, to, amount)`.
fn transfer_details(
    e: &Env,
    call: &ContractContext,
    token: &Address,
) -> Option<(MuxedAddress, i128)> {
    if call.contract != *token || call.fn_name != Symbol::new(e, "transfer") {
        return None;
    }
    let to: MuxedAddress = argument(e, call, 1)?;
    Some((to, argument(e, call, 2)?))
}

fn argument<T: TryFromVal<Env, Val>>(e: &Env, call: &ContractContext, index: u32) -> Option<T> {
    T::try_from_val(e, &call.args.get(index)?).ok()
}

/// Two devices can still cut off their owner. OpenZeppelin counts nothing here: with one signer
/// left nobody can unlock the account, and without the policy every signer has to sign, also a
/// lost one.
fn keep_usable(
    e: &Env,
    call: &ContractContext,
    rule: &storage::Rule,
    present: &Vec<Signer>,
    context_rule: &ContextRule,
) {
    let (account, rule_id) = rule;
    if call.contract != *account || argument(e, call, 0) != Some(*rule_id) {
        return;
    }
    let all = context_rule.signers.len();
    let is = |name: &str| call.fn_name == Symbol::new(e, name);
    if is("remove_signer") {
        // The account asks about every call of a transaction before it makes the first one, so
        // the signers it shows include those that earlier calls will remove.
        let removed = storage::removals(e, rule) + 1;
        if all < removed + 2 {
            panic_with_error!(e, Error::TwoSignersRequired);
        }
        storage::set_removals(e, rule, removed);
    } else if present.len() < all
        && (is("remove_policy")
            || is("remove_context_rule")
            || is("update_context_rule_valid_until"))
    {
        panic_with_error!(e, Error::AllSignersRequired);
    }
}

/// The lock outlives the incident. A stolen key stays stolen until its owner renews.
fn check_unlocked(e: &Env, rule: &storage::Rule, watched: &WatchedState) -> storage::Seen {
    let seen = storage::seen(e, rule);
    if watched.open || watched.incidents > seen.incidents || seen.during_incident {
        panic_with_error!(e, Error::Incident);
    }
    seen
}

/// Fails while the account is locked or a claim is open.
fn check_quiet(e: &Env, rule: &storage::Rule, settings: &Settings) -> storage::Seen {
    let watched = watched_state(e, settings);
    let seen = check_unlocked(e, rule, &watched);
    if watched.claim_pending {
        panic_with_error!(e, Error::Caution);
    }
    seen
}

fn valid_packages(packages: &Vec<WatchedPackage>) -> bool {
    (1..=MAX_PACKAGES).contains(&packages.len())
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
    let seen = check_quiet(e, rule, settings);
    let now = e.ledger().timestamp();
    if spend(e, rule, now / HOUR, settings.daily_limit, amount) {
        return;
    }

    let ready = storage::queued(e, rule, &to, amount).is_some_and(|at| {
        let from = at + settings.queue_delay;
        at > seen.at && (from..from + QUEUE_TIME).contains(&now)
    });
    if !ready {
        panic_with_error!(e, Error::NotQueued);
    }
    storage::remove_queued(e, rule, &to, amount);
}

/// Counts a payment against the limit, if it fits. An hour counts until the 24 after it have
/// passed, so no 24 hours ever see more than one limit.
fn spend(e: &Env, rule: &storage::Rule, hour: u64, limit: i128, amount: i128) -> bool {
    if amount <= 0 {
        return amount == 0;
    }
    let mut hours = storage::spending(e, rule);
    while hours.first().is_some_and(|(first, _)| first + 24 < hour) {
        hours.pop_front();
    }
    let spent: i128 = hours.iter().map(|(_, amount)| amount).sum();
    if amount > limit - spent {
        return false;
    }
    match hours.last() {
        Some((last, before)) if last == hour => {
            hours.set(hours.len() - 1, (hour, before + amount));
        }
        _ => hours.push_back((hour, amount)),
    }
    storage::set_spending(e, rule, &hours);
    true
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
