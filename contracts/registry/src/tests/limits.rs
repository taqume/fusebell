//! Input limits, authority and ledger lifetime.
use super::fixtures::*;
use super::std::panic::{catch_unwind, AssertUnwindSafe};
use crate::{evidence, Error, MAX_WINDOW};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec, Address, Bytes, BytesN, Vec,
};

#[test]
fn malformed_inputs_are_refused() {
    let s = Setup::real();
    for name in ["@stellar/stellar-sdk", "axios", "JSONStream", "n~a!'()*"] {
        assert_eq!(evidence::check_name(&s.b(name)), Ok(()));
    }
    let long = "n".repeat(215);
    for name in ["", "a b", "a\"b", "a\\b", "a:b", "é", long.as_str()] {
        assert_eq!(evidence::check_name(&s.b(name)), Err(Error::InvalidName));
    }
    for version in ["1.0.0", "0.0.0-guard.GABC", "2.0.0-rc.1+build-5"] {
        assert_eq!(evidence::check_version(&s.b(version)), Ok(()));
    }
    assert_eq!(evidence::check_version(&s.b(&"1".repeat(256))), Ok(()));
    let long = "1".repeat(257);
    for version in ["", "1.0.0:x", "1@2", "1/2", "1_0", "1 0", long.as_str()] {
        let result = evidence::check_version(&s.b(version));
        assert_eq!(result, Err(Error::InvalidVersion));
    }
    let good = integrity('a');
    assert_eq!(evidence::check_integrity(&s.b(&good)), Ok(()));
    let sha1 = good.replace("sha512", "sha1xx");
    for bad in [&good[..94], sha1.as_str(), ""] {
        let result = evidence::check_integrity(&s.b(bad));
        assert_eq!(result, Err(Error::InvalidIntegrity));
    }
}

#[test]
fn rules_need_sensible_amounts_and_periods() {
    let s = Setup::real();
    let owner = Address::generate(&s.e);
    let none = Bytes::new(&s.e);
    let watch = |fee: i128, window: u64| {
        flatten(
            s.client()
                .try_watch(&s.b("axios"), &owner, &s.b("1"), &none, &fee, &window),
        )
    };
    assert_eq!(watch(0, WINDOW), fails(Error::InvalidAmount));
    assert_eq!(watch(-1, WINDOW), fails(Error::InvalidAmount));
    assert_eq!(watch(FEE, WINDOW - 1), fails(Error::InvalidPeriod));
    // An endless window would keep a hunter's deposit forever.
    for endless in [MAX_WINDOW + 1, u64::MAX] {
        assert_eq!(watch(FEE, endless), fails(Error::InvalidPeriod));
    }
    assert_eq!(watch(FEE, WINDOW), Ok(()));
    assert_eq!(watch(FEE, WINDOW), fails(Error::AlreadyRegistered));
    let fund = s.client().try_fund(&s.b("axios"), &owner, &-5);
    assert_eq!(flatten(fund), fails(Error::InvalidAmount));
}

#[test]
fn registry_refuses_zero_periods() {
    let s = Setup::real();
    let config = s.client().config();
    for (lag, window, age) in [(0, 1, 1), (1, 0, 1), (1, 1, 0)] {
        let args = (
            config.npm_key.clone(),
            config.rekor_key.clone(),
            config.token.clone(),
            lag as u64,
            window as u64,
            age as u64,
        );
        let deploy = catch_unwind(AssertUnwindSafe(|| s.e.register(crate::Registry, args)));
        assert!(deploy.is_err());
    }
}

#[test]
fn lists_are_bounded() {
    let s = Setup::real();
    let owner = s.watch("axios", &[]);
    let name = s.b("axios");
    let guard = Address::generate(&s.e);
    let guards: Vec<_> = vec![&s.e, guard.clone(), guard.clone(), guard.clone()];
    s.client().guards(&name, &owner, &guards);
    let mut many = guards.clone();
    many.append(&guards);
    let result = s.client().try_guards(&name, &owner, &many);
    assert_eq!(flatten(result), fails(Error::TooManyEntries));

    let key = BytesN::from_array(&s.e, &[4; 65]);
    for index in 1..=5 {
        assert_eq!(s.client().add_key(&name, &owner, &key), index);
    }
    let result = s.client().try_add_key(&name, &owner, &key);
    assert_eq!(flatten(result), fails(Error::TooManyEntries));
}

#[test]
fn unknown_records_fail_loudly() {
    let s = Setup::real();
    let stranger = Address::generate(&s.e);
    let state = s.client().try_state(&s.b("axios"), &stranger);
    assert_eq!(flatten(state), fails(Error::NotRegistered));
    let result = s.accuse(&axios(), &stranger, 1);
    assert_eq!(result, fails(Error::NotRegistered));
}

#[test]
fn only_the_owner_manages_a_record() {
    let s = Setup::real();
    let owner = s.watch("axios", &[]);
    let (name, client) = (s.b("axios"), s.client());
    let version = s.b("1.0.0");
    let key = BytesN::from_array(&s.e, &[4; 65]);
    s.client().leave(&name, &owner);
    s.advance(7 * 86_400);

    s.e.set_auths(&[]);
    assert!(client.try_fund(&name, &owner, &1).is_err());
    assert!(client.try_leave(&name, &owner).is_err());
    assert!(client.try_withdraw(&name, &owner).is_err());
    assert!(client.try_clear(&name, &owner).is_err());
    assert!(client.try_add_key(&name, &owner, &key).is_err());
    assert!(client.try_guards(&name, &owner, &vec![&s.e]).is_err());
    assert!(client.try_retire(&name, &owner).is_err());
    assert!(client.try_revoke(&name, &owner, &version).is_err());
    let hash = BytesN::from_array(&s.e, &[1; 32]);
    assert!(client.try_add_log(&name, &owner, &key, &hash).is_err());
    let approve = client.try_approve(&name, &owner, &version, &s.b(&integrity('a')));
    assert!(approve.is_err());
    let other = Address::generate(&s.e);
    let watch = client.try_watch(&name, &other, &s.b("1"), &Bytes::new(&s.e), &1, &WINDOW);
    assert!(watch.is_err());
}

/// Testnet archives persistent entries after about 7 days and drops temporary ones after an
/// hour, unless the contract extends them.
#[test]
fn records_and_seals_outlive_the_network_defaults() {
    const DAY: u32 = 17_280;
    let s = Setup::real();
    s.e.ledger().with_mut(|l| {
        l.min_persistent_entry_ttl = 7 * DAY;
        l.min_temp_entry_ttl = 720;
        l.max_entry_ttl = 180 * DAY;
    });
    let registry = Setup::real_in(&s.e);
    let owner = registry.watch("axios", &["1.14.0"]);
    registry.seal(&axios(), &owner, &registry.hunter, 1);
    s.e.ledger().with_mut(|l| l.sequence_number += DAY);
    let result = registry.client().try_accuse(
        &registry.b("axios"),
        &owner,
        &registry.b(axios().version),
        &registry.b(axios().integrity),
        &BytesN::from_array(&s.e, &axios().signature),
        &registry.hunter,
        &BytesN::from_array(&s.e, &[1; 32]),
        &0,
    );
    assert_eq!(flatten(result), Ok(()));

    // Reads alone keep a record alive.
    for _ in 0..4 {
        s.e.ledger().with_mut(|l| l.sequence_number += 50 * DAY);
        assert_eq!(registry.state("axios", &owner), (0, false, true));
    }
}
