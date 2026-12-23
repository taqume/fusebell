//! Rule A: the team's own package.
use super::fixtures::*;
use super::std::{format, vec::Vec};
use crate::Error;
use soroban_sdk::{testutils::Address as _, Address, Bytes, BytesN};

const PKG: &str = "wallet";

fn setup() -> (Setup, FakeNpm, Address) {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.claim(&npm, PKG, OWNER, &["1.0.0"]);
    (s, npm, owner)
}

fn approve(s: &Setup, owner: &Address, version: &str, integrity: &str) {
    s.client()
        .approve(&s.b(PKG), owner, &s.b(version), &s.b(integrity));
}

#[test]
fn unapproved_release_pays_the_hunter_and_opens_the_incident() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    assert_eq!(s.seal_and_report(&bad, &owner, 1), Ok(FEE));
    assert_eq!(s.balance(&s.hunter), 1000 + FEE);
    assert_eq!(s.state(PKG, &owner), (1, true, false));
}

#[test]
fn copied_or_repeated_reports_earn_nothing() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    let copycat = Address::generate(&s.e);
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(5);
    let steal = |salt| s.report(&bad, &owner, &copycat, salt, 0, None);
    assert_eq!(steal(1), fails(Error::SealNotFound));
    s.seal(&bad, &owner, &copycat, 2);
    assert_eq!(steal(2), fails(Error::SealTooFresh));
    assert_eq!(s.report(&bad, &owner, &s.hunter, 1, 0, None), Ok(FEE));
    s.advance(5);
    assert_eq!(steal(2), fails(Error::NotReportable));
    assert_eq!(s.balance(&copycat), 0);
    assert_eq!(s.state(PKG, &owner).0, 1);
}

#[test]
fn mature_approval_blocks_a_report() {
    let (s, npm, owner) = setup();
    let good = fake_release(&npm, PKG, "1.0.1", 'x');
    approve(&s, &owner, good.version, good.integrity);
    s.advance(LAG);
    assert_eq!(
        s.seal_and_report(&good, &owner, 1),
        fails(Error::NotReportable)
    );
    assert_eq!(s.state(PKG, &owner), (0, false, false));
}

#[test]
fn approval_after_the_seal_changes_nothing() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(5);
    approve(&s, &owner, bad.version, bad.integrity);
    s.advance(LAG * 2);
    assert_eq!(s.report(&bad, &owner, &s.hunter, 1, 0, None), Ok(FEE));
}

#[test]
fn hurried_approval_does_not_hide_a_release() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    approve(&s, &owner, bad.version, bad.integrity);
    s.advance(300);
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(3600);
    assert_eq!(s.report(&bad, &owner, &s.hunter, 1, 0, None), Ok(FEE));
}

#[test]
fn approving_the_same_file_again_keeps_the_first_time() {
    let (s, npm, owner) = setup();
    let good = fake_release(&npm, PKG, "1.0.1", 'x');
    approve(&s, &owner, good.version, good.integrity);
    s.advance(LAG);
    approve(&s, &owner, good.version, good.integrity);
    assert_eq!(
        s.seal_and_report(&good, &owner, 1),
        fails(Error::NotReportable)
    );
}

#[test]
fn approval_covers_one_exact_file() {
    let (s, npm, owner) = setup();
    approve(&s, &owner, "1.0.1", &integrity('a'));
    s.advance(LAG);
    let swapped = fake_release(&npm, PKG, "1.0.1", 'x');
    assert_eq!(s.seal_and_report(&swapped, &owner, 1), Ok(FEE));
}

#[test]
fn closed_release_cannot_be_approved() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    s.seal_and_report(&bad, &owner, 1).unwrap();
    let result = s
        .client()
        .try_approve(&s.b(PKG), &owner, &s.b(bad.version), &s.b(bad.integrity));
    assert_eq!(flatten(result), fails(Error::AlreadyClosed));
}

#[test]
fn seal_guessed_before_publication_does_not_match() {
    let (s, npm, owner) = setup();
    let good = fake_release(&npm, PKG, "1.0.1", 'x');
    let mut guess = good;
    guess.signature = [0; 64];
    s.seal(&guess, &owner, &s.hunter, 1);
    s.advance(86_400);
    approve(&s, &owner, good.version, good.integrity);
    s.advance(LAG);
    assert_eq!(
        s.report(&good, &owner, &s.hunter, 1, 0, None),
        fails(Error::SealNotFound)
    );
}

#[test]
fn sealing_again_keeps_the_first_time() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    approve(&s, &owner, bad.version, bad.integrity);
    s.advance(5);
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(LAG);
    // A third party repeats the seal, hoping the later time makes the approval count.
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(5);
    assert_eq!(s.report(&bad, &owner, &s.hunter, 1, 0, None), Ok(FEE));
}

#[test]
fn releases_before_registration_are_not_reportable() {
    let (s, npm, owner) = setup();
    let old = fake_release(&npm, PKG, "1.0.0", 'x');
    assert_eq!(
        s.seal_and_report(&old, &owner, 1),
        fails(Error::NotReportable)
    );
    // Neither is the release that proved ownership.
    let guard = fake_release(&npm, PKG, &format!("0.0.0-guard.{OWNER}"), 'g');
    assert_eq!(
        s.seal_and_report(&guard, &owner, 2),
        fails(Error::NotReportable)
    );
}

#[test]
fn approving_an_old_release_does_not_make_it_reportable() {
    let (s, npm, owner) = setup();
    let old = fake_release(&npm, PKG, "1.0.0", 'x');
    let approval = s.client().try_approve(
        &s.b(PKG),
        &owner,
        &s.b(old.version),
        &s.b(&format!("sha512-{}==", "y".repeat(86))),
    );
    assert_eq!(flatten(approval), fails(Error::AlreadyClosed));
    assert_eq!(
        s.seal_and_report(&old, &owner, 1),
        fails(Error::NotReportable)
    );
}

#[test]
fn one_incident_pays_once_across_a_large_history() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let history: Vec<&str> = include_str!("../../testdata/injective_versions.txt")
        .lines()
        .collect();
    let owner = s.claim(&npm, PKG, OWNER, &history);
    for (salt, version) in [
        history[0],
        history[history.len() / 2],
        history[history.len() - 1],
    ]
    .iter()
    .enumerate()
    {
        let old = fake_release(&npm, PKG, version, 'x');
        assert_eq!(
            s.seal_and_report(&old, &owner, salt as u8),
            fails(Error::NotReportable)
        );
    }

    let report = |version: &str, salt| {
        let bad = fake_release(&npm, PKG, version, 'x');
        s.seal_and_report(&bad, &owner, salt)
    };
    assert_eq!(report("1.20.21", 10), Ok(FEE));
    for (salt, version) in (11..).zip(["1.20.22", "1.20.23", "9.9.1", "9.9.2"]) {
        assert_eq!(
            report(version, salt),
            Ok(0),
            "same incident, no second bounty"
        );
    }
    s.client().clear(&s.b(PKG), &owner);
    assert_eq!(report("9.9.4", 20), Ok(FEE));
    let record = s.client().record(&s.b(PKG), &owner);
    assert_eq!((record.pot, record.status.count), (400, 6));
}

#[test]
fn records_of_other_owners_are_separate() {
    let (s, npm, owner) = setup();
    let squatter = s.claim(&npm, PKG, OTHER_OWNER, &["1.0.0"]);
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    assert_eq!(s.seal_and_report(&bad, &squatter, 1), Ok(FEE));
    assert_eq!(s.state(PKG, &owner), (0, false, false));

    // The squatter's approval does not cover the real record.
    let next = fake_release(&npm, PKG, "1.0.2", 'x');
    approve(&s, &squatter, next.version, next.integrity);
    s.advance(LAG);
    assert_eq!(s.seal_and_report(&next, &owner, 2), Ok(FEE));
    assert_eq!(s.client().record(&s.b(PKG), &squatter).status.count, 1);
}

#[test]
fn a_seal_cannot_be_used_up_in_another_record() {
    let (s, npm, owner) = setup();
    // The hijacker can publish, so they can also register the package for themselves.
    let hijacker = s.claim(&npm, PKG, OTHER_OWNER, &["1.0.0"]);
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(5);
    let diverted = s.report(&bad, &hijacker, &s.hunter, 1, 0, None);
    assert_eq!(diverted, fails(Error::SealNotFound));
    assert_eq!(s.report(&bad, &owner, &s.hunter, 1, 0, None), Ok(FEE));
}

#[test]
fn a_new_npm_key_counts_only_for_the_team_that_added_it() {
    let (s, npm, owner) = setup();
    let other = s.claim(&npm, PKG, OTHER_OWNER, &["1.0.0"]);
    let rotated = FakeNpm::new(9);
    let key = BytesN::from_array(&s.e, &rotated.public_key());
    let bad = fake_release(&rotated, PKG, "1.0.1", 'x');
    let report = |salt| {
        s.seal(&bad, &owner, &s.hunter, salt);
        s.advance(5);
        s.report(&bad, &owner, &s.hunter, salt, 1, None)
    };
    assert_eq!(report(1), fails(Error::UnknownKey));
    s.client().add_key(&s.b(PKG), &other, &key);
    assert_eq!(report(2), fails(Error::UnknownKey));
    assert_eq!(s.client().add_key(&s.b(PKG), &owner, &key), 1);
    // An owner could add a key of their own to take the bounty back, so it counts after a notice.
    assert_eq!(report(3), fails(Error::UnknownKey));
    s.advance(7 * 86_400);
    assert_eq!(report(4), Ok(FEE));
}

#[test]
fn clearing_never_lowers_the_count() {
    let (s, npm, owner) = setup();
    let bad = fake_release(&npm, PKG, "1.0.1", 'x');
    s.seal_and_report(&bad, &owner, 1).unwrap();
    s.client().clear(&s.b(PKG), &owner);
    assert_eq!(s.state(PKG, &owner), (1, false, false));
    let again = s.client().try_clear(&s.b(PKG), &owner);
    assert_eq!(flatten(again), fails(Error::NoIncident));
}

#[test]
fn ownership_needs_npms_signature_on_the_owners_address() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let claim = |version: &str, signature: [u8; 64], baseline: &Bytes| {
        flatten(s.client().try_claim(
            &s.b(PKG),
            &s.b(version),
            &s.b(&integrity('g')),
            &BytesN::from_array(&s.e, &signature),
            baseline,
            &FEE,
        ))
    };
    let guard = format!("0.0.0-guard.{OWNER}");
    let signature = npm.sign(PKG, &guard, &integrity('g'));
    let none = Bytes::new(&s.e);

    let other = format!("0.0.0-guard.{OTHER_OWNER}");
    assert_eq!(claim(&other, signature, &none), Err(Failure::Trap));
    let plain = npm.sign(PKG, "1.0.0", &integrity('g'));
    assert_eq!(
        claim("1.0.0", plain, &none),
        fails(Error::InvalidGuardVersion)
    );

    let sorted = baseline(&s.e, &["1.0.0", "1.0.1"]);
    let mut reversed = sorted.slice(16..);
    reversed.append(&sorted.slice(..16));
    let mut repeated = sorted.slice(..16);
    repeated.append(&sorted.slice(..16));
    for bad in [reversed, repeated, sorted.slice(..15)] {
        assert_eq!(
            claim(&guard, signature, &bad),
            fails(Error::InvalidBaseline)
        );
    }
    assert_eq!(claim(&guard, signature, &sorted), Ok(()));
    assert_eq!(s.e.auths()[0].0, Address::from_str(&s.e, OWNER));
    assert_eq!(
        claim(&guard, signature, &sorted),
        fails(Error::AlreadyRegistered)
    );
}
