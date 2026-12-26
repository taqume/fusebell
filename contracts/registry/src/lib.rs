#![no_std]
//! Fusebell registry: package rules, bounties, proofs and incidents.
//!
//! A record belongs to one package *and* one owner, so nobody can squat a package name or touch
//! another team's record. npm's own release signature is the evidence for every incident except
//! `panic`, which a listed guard raises and which never pays.

// Contract arguments are part of the public interface, so they stay flat.
#![allow(clippy::too_many_arguments)]

use soroban_sdk::{contract, contractimpl, token, Address, Bytes, BytesN, Env, Vec};

mod build_proof;
mod events;
mod evidence;
mod storage;
mod time_proof;
mod types;

pub use types::{
    BuildProof, Claim, Config, Error, ExtraKey, Mode, Record, Release, Rule, Status, TimeProof,
};

use storage::Id;

/// Notice an owner gives before taking the bounty back.
const WITHDRAWAL_NOTICE: u64 = 7 * 86_400;
/// Longest challenge window. A claim holds the hunter's deposit until it ends.
const MAX_WINDOW: u64 = 7 * 86_400;
const MAX_GUARDS: u32 = 5;
const MAX_EXTRA_KEYS: u32 = 5;
const GUARD_PREFIX: &[u8] = b"0.0.0-guard.";
/// The prefix and a 56-character `G...` address.
const GUARD_VERSION_LEN: u32 = 68;

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    pub fn __constructor(
        e: Env,
        npm_key: BytesN<65>,
        rekor_key: BytesN<65>,
        token: Address,
        approval_lag: u64,
        min_window: u64,
    ) -> Result<(), Error> {
        if approval_lag == 0 || min_window == 0 {
            return Err(Error::InvalidPeriod);
        }
        let config = Config {
            npm_key,
            rekor_key,
            token,
            approval_lag,
            min_window,
        };
        storage::set_config(&e, &config);
        Ok(())
    }

    // ---- Registration ----

    /// Rule A. npm's signature on `0.0.0-guard.<owner>` proves the package belongs to `owner`.
    /// Releases in `baseline` predate the record and can never be reported.
    pub fn claim(
        e: Env,
        name: Bytes,
        version: Bytes,
        integrity: Bytes,
        signature: BytesN<64>,
        baseline: Bytes,
        fee: i128,
    ) -> Result<(), Error> {
        evidence::check_name(&name)?;
        evidence::check_integrity(&integrity)?;
        evidence::check_baseline(&baseline)?;
        check_amount(fee)?;
        let owner = guard_version_owner(&e, &version)?;
        owner.require_auth();
        let npm_key = storage::config(&e).npm_key;
        evidence::verify_npm_signature(&e, &npm_key, &name, &version, &integrity, &signature);

        let id = evidence::record_id(&e, &name, &owner);
        let rule = Rule {
            mode: Mode::Own,
            fee,
        };
        storage::create(&e, &id, &rule, &baseline)?;
        storage::set_release(&e, &id, &version, &Release::Closed);
        events::Claimed {
            id,
            name,
            owner,
            fee,
        }
        .publish(&e);
        Ok(())
    }

    /// Rule B. Watches a dependency whose author does not take part. `repository` is the number
    /// GitHub gave the repository that builds its releases.
    pub fn watch(
        e: Env,
        name: Bytes,
        owner: Address,
        repository: Bytes,
        baseline: Bytes,
        fee: i128,
        window: u64,
    ) -> Result<(), Error> {
        owner.require_auth();
        evidence::check_name(&name)?;
        evidence::check_repository(&repository)?;
        evidence::check_baseline(&baseline)?;
        check_amount(fee)?;
        if window < storage::config(&e).min_window || window > MAX_WINDOW {
            return Err(Error::InvalidPeriod);
        }

        let id = evidence::record_id(&e, &name, &owner);
        let rule = Rule {
            mode: Mode::Dependency(window, repository.clone()),
            fee,
        };
        storage::create(&e, &id, &rule, &baseline)?;
        events::Watched {
            id,
            name,
            owner,
            fee,
            window,
            repository,
        }
        .publish(&e);
        Ok(())
    }

    // ---- Team ----

    /// Approves one exact file. It counts `approval_lag` seconds later.
    pub fn approve(
        e: Env,
        name: Bytes,
        owner: Address,
        version: Bytes,
        integrity: Bytes,
    ) -> Result<(), Error> {
        let (id, rule) = owned_record(&e, &name, &owner)?;
        // A dependency rule has no approvals: otherwise the owner could silence a true claim.
        if rule.mode != Mode::Own {
            return Err(Error::WrongMode);
        }
        evidence::check_version(&version)?;
        evidence::check_integrity(&integrity)?;
        match storage::release(&e, &id, &version) {
            Some(Release::Closed) => return Err(Error::AlreadyClosed),
            // Approving the same file twice must not restart its clock.
            Some(Release::Approved(_, approved)) if approved == integrity => return Ok(()),
            // An approval of an old release would only make it reportable.
            None if evidence::in_baseline(&e, &id, &version) => return Err(Error::AlreadyClosed),
            _ => {}
        }

        let approval = Release::Approved(e.ledger().timestamp(), integrity.clone());
        storage::set_release(&e, &id, &version, &approval);
        events::Approved {
            id,
            version,
            integrity,
        }
        .publish(&e);
        Ok(())
    }

    /// Adds to the bounty. Cancels a withdrawal notice, so a bounty is never both advertised and
    /// free to vanish without a new notice.
    pub fn fund(e: Env, name: Bytes, owner: Address, amount: i128) -> Result<(), Error> {
        let (id, _) = owned_record(&e, &name, &owner)?;
        check_amount(amount)?;
        storage::set_pot(&e, &id, storage::pot(&e, &id) + amount);
        storage::set_leaving(&e, &id, None);
        token(&e).transfer(&owner, e.current_contract_address(), &amount);
        events::Funded { id, amount }.publish(&e);
        Ok(())
    }

    /// Announces the withdrawal. Reports in the next seven days still pay.
    pub fn leave(e: Env, name: Bytes, owner: Address) -> Result<(), Error> {
        let (id, _) = owned_record(&e, &name, &owner)?;
        storage::set_leaving(&e, &id, Some(e.ledger().timestamp()));
        events::Leaving { id }.publish(&e);
        Ok(())
    }

    /// Returns the bounty after the notice. Refused while an incident or a claim is open.
    pub fn withdraw(e: Env, name: Bytes, owner: Address) -> Result<i128, Error> {
        let (id, _) = owned_record(&e, &name, &owner)?;
        let since = storage::leaving(&e, &id).ok_or(Error::NoticeRequired)?;
        if e.ledger().timestamp() < since + WITHDRAWAL_NOTICE {
            return Err(Error::NoticeRequired);
        }
        let status = storage::status(&e, &id)?;
        if status.open {
            return Err(Error::IncidentOpen);
        }
        if status.pending > 0 {
            return Err(Error::ClaimPending);
        }

        let amount = storage::pot(&e, &id);
        storage::set_pot(&e, &id, 0);
        storage::set_leaving(&e, &id, None);
        pay(&e, &owner, amount);
        events::Withdrawn { id, amount }.publish(&e);
        Ok(amount)
    }

    /// Lists the people who may each raise `panic` alone.
    pub fn guards(e: Env, name: Bytes, owner: Address, list: Vec<Address>) -> Result<(), Error> {
        let (id, _) = owned_record(&e, &name, &owner)?;
        if list.len() > MAX_GUARDS {
            return Err(Error::TooManyEntries);
        }
        storage::set_guards(&e, &id, &list);
        events::GuardsSet {
            id,
            count: list.len(),
        }
        .publish(&e);
        Ok(())
    }

    /// Opens an incident without npm evidence. Pays nothing and leaves the bounty claimable.
    pub fn panic(e: Env, name: Bytes, owner: Address, guard: Address) -> Result<(), Error> {
        guard.require_auth();
        let id = evidence::record_id(&e, &name, &owner);
        let mut status = storage::status(&e, &id)?;
        if !storage::guards(&e, &id).contains(&guard) {
            return Err(Error::NotGuard);
        }
        if status.open {
            return Err(Error::IncidentOpen);
        }
        status.count += 1;
        status.open = true;
        storage::set_status(&e, &id, &status);
        events::Panicked { id, guard }.publish(&e);
        Ok(())
    }

    /// Closes the incident. The count stays: each account owner still has to renew.
    pub fn clear(e: Env, name: Bytes, owner: Address) -> Result<(), Error> {
        let (id, _) = owned_record(&e, &name, &owner)?;
        let mut status = storage::status(&e, &id)?;
        if !status.open {
            return Err(Error::NoIncident);
        }
        status.open = false;
        status.paid = false;
        storage::set_status(&e, &id, &status);
        events::Cleared { id }.publish(&e);
        Ok(())
    }

    /// Accepts a new npm signing key for this record only. Returns its key index. The key counts
    /// after the withdrawal notice: with a key of their own, an owner could otherwise report to
    /// themselves and take an advertised bounty back at once.
    pub fn add_key(e: Env, name: Bytes, owner: Address, key: BytesN<65>) -> Result<u32, Error> {
        let (id, _) = owned_record(&e, &name, &owner)?;
        let mut keys = storage::extra_keys(&e, &id);
        if keys.len() >= MAX_EXTRA_KEYS {
            return Err(Error::TooManyEntries);
        }
        keys.push_back(ExtraKey {
            key: key.clone(),
            since: e.ledger().timestamp() + WITHDRAWAL_NOTICE,
        });
        storage::set_extra_keys(&e, &id, &keys);
        events::KeyAdded { id, key }.publish(&e);
        Ok(keys.len())
    }

    // ---- Hunters ----

    /// Commits to a report before revealing it. Use `sha256(name || version || signature ||
    /// XDR(owner) || XDR(hunter) || salt)`. It can be opened from the next ledger on.
    pub fn seal(e: Env, hash: BytesN<32>) {
        if storage::add_seal(&e, &hash) {
            events::Sealed { hash }.publish(&e);
        }
    }

    /// Rule A proof: npm signed a release the team did not approve in time. Pays the bounty and
    /// opens the incident in the same transaction. A time proof exposes approvals made after
    /// publication.
    pub fn report(
        e: Env,
        name: Bytes,
        owner: Address,
        version: Bytes,
        integrity: Bytes,
        signature: BytesN<64>,
        hunter: Address,
        salt: BytesN<32>,
        key_index: u32,
        time_proof: Option<TimeProof>,
    ) -> Result<i128, Error> {
        let id = evidence::record_id(&e, &name, &owner);
        let rule = storage::rule(&e, &id)?;
        if rule.mode != Mode::Own {
            return Err(Error::WrongMode);
        }
        evidence::check_version(&version)?;
        evidence::check_integrity(&integrity)?;
        let (seal, sealed_at) =
            evidence::open_seal(&e, &name, &version, &signature, &owner, &hunter, &salt)?;
        let config = storage::config(&e);
        let npm_key = npm_key(&e, &id, &config, key_index)?;
        evidence::verify_npm_signature(&e, &npm_key, &name, &version, &integrity, &signature);

        let mut published_by = sealed_at;
        if let Some(proof) = time_proof {
            let logged_at =
                time_proof::verify(&e, &config.rekor_key, &name, &version, &integrity, &proof)?;
            published_by = published_by.min(logged_at);
        }
        let authorised = match storage::release(&e, &id, &version) {
            Some(Release::Closed) => true,
            Some(Release::Approved(at, approved)) => {
                approved == integrity && at + config.approval_lag <= published_by
            }
            None => evidence::in_baseline(&e, &id, &version),
        };
        if authorised {
            return Err(Error::NotReportable);
        }

        storage::remove_seal(&e, &seal);
        storage::set_release(&e, &id, &version, &Release::Closed);
        let paid = open_incident(&e, &id, &rule, storage::status(&e, &id)?);
        pay(&e, &hunter, paid);
        events::Reported {
            id,
            version,
            integrity,
            hunter,
            paid,
        }
        .publish(&e);
        Ok(paid)
    }

    /// Rule B claim: npm signed a release that the package's repository did not build. Subscribed accounts turn
    /// cautious at once. The hunter deposits the bounty amount until the claim is decided.
    pub fn accuse(
        e: Env,
        name: Bytes,
        owner: Address,
        version: Bytes,
        integrity: Bytes,
        signature: BytesN<64>,
        hunter: Address,
        salt: BytesN<32>,
        key_index: u32,
    ) -> Result<(), Error> {
        hunter.require_auth();
        let id = evidence::record_id(&e, &name, &owner);
        let rule = storage::rule(&e, &id)?;
        if rule.mode == Mode::Own {
            return Err(Error::WrongMode);
        }
        evidence::check_version(&version)?;
        evidence::check_integrity(&integrity)?;
        let (seal, _) =
            evidence::open_seal(&e, &name, &version, &signature, &owner, &hunter, &salt)?;
        let npm_key = npm_key(&e, &id, &storage::config(&e), key_index)?;
        evidence::verify_npm_signature(&e, &npm_key, &name, &version, &integrity, &signature);
        if storage::claim(&e, &id, &version).is_some() {
            return Err(Error::ClaimPending);
        }
        if storage::release(&e, &id, &version).is_some() || evidence::in_baseline(&e, &id, &version)
        {
            return Err(Error::NotReportable);
        }

        storage::remove_seal(&e, &seal);
        let claim = Claim {
            at: e.ledger().timestamp(),
            integrity: integrity.clone(),
            hunter: hunter.clone(),
            deposit: rule.fee,
        };
        storage::set_claim(&e, &id, &version, &claim);
        let mut status = storage::status(&e, &id)?;
        status.pending += 1;
        storage::set_status(&e, &id, &status);
        token(&e).transfer(&hunter, e.current_contract_address(), &claim.deposit);
        events::Accused {
            id,
            version,
            integrity,
            hunter,
            deposit: claim.deposit,
        }
        .publish(&e);
        Ok(())
    }

    /// Cancels a false claim with the build record of the package's own repository. Half of the
    /// deposit goes to `to`, the rest joins the bounty: whoever brings the record against their own
    /// claim must not get everything back. A withdrawal notice stays as it is, because a stranger
    /// could otherwise cancel it again and again. Returns what `to` was paid.
    ///
    /// Works until `settle` is called, even after the window: the truth beats the clock.
    pub fn refute(
        e: Env,
        name: Bytes,
        owner: Address,
        version: Bytes,
        proof: BuildProof,
        to: Address,
    ) -> Result<i128, Error> {
        let id = evidence::record_id(&e, &name, &owner);
        let claim = storage::claim(&e, &id, &version).ok_or(Error::ClaimNotFound)?;
        let Mode::Dependency(_, repository) = storage::rule(&e, &id)?.mode else {
            return Err(Error::WrongMode);
        };
        build_proof::verify(&e, &repository, &name, &version, &claim.integrity, &proof)?;

        let status = close_claim(&e, &id, &version)?;
        storage::set_status(&e, &id, &status);
        let paid = claim.deposit / 2;
        let kept = claim.deposit - paid;
        storage::set_pot(&e, &id, storage::pot(&e, &id) + kept);
        pay(&e, &to, paid);
        events::Refuted {
            id,
            version,
            to,
            paid,
            kept,
        }
        .publish(&e);
        Ok(paid)
    }

    /// Confirms a claim nobody refuted within the window. Anyone may call it. Returns the bounty
    /// paid on top of the returned deposit. A hunter who cannot receive money must not keep the
    /// claim open, so theirs is set aside for `collect`.
    pub fn settle(e: Env, name: Bytes, owner: Address, version: Bytes) -> Result<i128, Error> {
        let id = evidence::record_id(&e, &name, &owner);
        let claim = storage::claim(&e, &id, &version).ok_or(Error::ClaimNotFound)?;
        let rule = storage::rule(&e, &id)?;
        let Mode::Dependency(window, _) = rule.mode else {
            return Err(Error::WrongMode);
        };
        if e.ledger().timestamp() < claim.at + window {
            return Err(Error::ChallengeOpen);
        }

        let status = close_claim(&e, &id, &version)?;
        let bounty = open_incident(&e, &id, &rule, status);
        let total = bounty + claim.deposit;
        let (paid, owed) = if send(&e, &claim.hunter, total) {
            (bounty, 0)
        } else {
            let waiting = storage::owed(&e, &claim.hunter);
            storage::set_owed(&e, &claim.hunter, waiting + total);
            (0, total)
        };
        events::Settled {
            id,
            version,
            hunter: claim.hunter,
            paid,
            owed,
        }
        .publish(&e);
        Ok(paid)
    }

    /// Sends a hunter what `settle` could not. Anyone may call it, the money has one receiver.
    pub fn collect(e: Env, hunter: Address) -> Result<i128, Error> {
        let amount = storage::owed(&e, &hunter);
        if amount == 0 {
            return Err(Error::NothingOwed);
        }
        storage::set_owed(&e, &hunter, 0);
        pay(&e, &hunter, amount);
        events::Collected { hunter, amount }.publish(&e);
        Ok(amount)
    }

    // ---- Reads ----

    /// Fails unless npm signed exactly this file for this name and version. Needs no record, so
    /// anyone can test a signature without sending a transaction.
    pub fn verify(
        e: Env,
        name: Bytes,
        version: Bytes,
        integrity: Bytes,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        evidence::check_name(&name)?;
        evidence::check_version(&version)?;
        evidence::check_integrity(&integrity)?;
        let npm_key = storage::config(&e).npm_key;
        evidence::verify_npm_signature(&e, &npm_key, &name, &version, &integrity, &signature);
        Ok(())
    }

    /// `(incident count, incident open, claim pending)`: all an account has to know. Fails for an
    /// unknown record, so a mistyped owner is noticed at installation and not after a theft.
    pub fn state(e: Env, name: Bytes, owner: Address) -> Result<(u32, bool, bool), Error> {
        let status = storage::status(&e, &evidence::record_id(&e, &name, &owner))?;
        Ok((status.count, status.open, status.pending > 0))
    }

    pub fn record(e: Env, name: Bytes, owner: Address) -> Result<Record, Error> {
        let id = evidence::record_id(&e, &name, &owner);
        Ok(Record {
            rule: storage::rule(&e, &id)?,
            status: storage::status(&e, &id)?,
            pot: storage::pot(&e, &id),
            leaving: storage::leaving(&e, &id),
            guards: storage::guards(&e, &id),
            extra_keys: storage::extra_keys(&e, &id),
        })
    }

    pub fn release_of(e: Env, name: Bytes, owner: Address, version: Bytes) -> Option<Release> {
        storage::release(&e, &evidence::record_id(&e, &name, &owner), &version)
    }

    pub fn claim_of(e: Env, name: Bytes, owner: Address, version: Bytes) -> Option<Claim> {
        storage::claim(&e, &evidence::record_id(&e, &name, &owner), &version)
    }

    /// What waits for `collect`.
    pub fn owed(e: Env, hunter: Address) -> i128 {
        storage::owed(&e, &hunter)
    }

    pub fn config(e: Env) -> Config {
        storage::config(&e)
    }
}

/// Checks the owner's authority over an existing record.
fn owned_record(e: &Env, name: &Bytes, owner: &Address) -> Result<(Id, Rule), Error> {
    owner.require_auth();
    let id = evidence::record_id(e, name, owner);
    let rule = storage::rule(e, &id)?;
    storage::extend_baseline(e, &id);
    Ok((id, rule))
}

fn guard_version_owner(e: &Env, version: &Bytes) -> Result<Address, Error> {
    let prefix = Bytes::from_slice(e, GUARD_PREFIX);
    let split = prefix.len();
    if version.len() != GUARD_VERSION_LEN
        || version.slice(..split) != prefix
        || version.get(split) != Some(b'G')
    {
        return Err(Error::InvalidGuardVersion);
    }
    Ok(Address::from_string_bytes(&version.slice(split..)))
}

/// Index 0 is the key fixed at deployment, the others were added by the record's owner.
fn npm_key(e: &Env, id: &Id, config: &Config, index: u32) -> Result<BytesN<65>, Error> {
    match index.checked_sub(1) {
        None => Ok(config.npm_key.clone()),
        Some(extra) => storage::extra_keys(e, id)
            .get(extra)
            .filter(|entry| entry.since <= e.ledger().timestamp())
            .map(|entry| entry.key)
            .ok_or(Error::UnknownKey),
    }
}

/// Removes a decided claim. The caller stores the returned status.
fn close_claim(e: &Env, id: &Id, version: &Bytes) -> Result<Status, Error> {
    storage::remove_claim(e, id, version);
    storage::set_release(e, id, version, &Release::Closed);
    let mut status = storage::status(e, id)?;
    status.pending -= 1;
    Ok(status)
}

/// Counts an incident and takes the bounty out of the pot. One open incident pays once, so a
/// burst of bad releases cannot drain it.
fn open_incident(e: &Env, id: &Id, rule: &Rule, mut status: Status) -> i128 {
    let pot = storage::pot(e, id);
    let paid = if status.paid { 0 } else { rule.fee.min(pot) };
    status.count += 1;
    status.open = true;
    status.paid = true;
    storage::set_status(e, id, &status);
    storage::set_pot(e, id, pot - paid);
    paid
}

fn check_amount(amount: i128) -> Result<(), Error> {
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    Ok(())
}

fn token(e: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(e, &storage::config(e).token)
}

/// Like `pay`, but reports a failure instead of undoing the whole call. Whoever calls the contract
/// can cause such a failure, for example from deep inside other contracts, so it must never cost
/// the receiver anything. Missing resources or footprint entries still undo everything.
fn send(e: &Env, to: &Address, amount: i128) -> bool {
    let sent = token(e).try_transfer(&e.current_contract_address(), to, &amount);
    matches!(sent, Ok(Ok(())))
}

fn pay(e: &Env, to: &Address, amount: i128) {
    if amount > 0 {
        token(e).transfer(&e.current_contract_address(), to, &amount);
    }
}

#[cfg(test)]
mod tests;
