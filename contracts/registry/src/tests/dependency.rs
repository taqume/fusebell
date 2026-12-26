//! Rule B: a dependency whose author does not take part. All signatures and records are real.
use super::fixtures::*;
use crate::Error;
use soroban_sdk::{testutils::Address as _, vec, Address};

#[test]
fn hijacked_axios_is_caught_without_its_authors() {
    let s = Setup::real();
    let bad = axios();
    let owner = s.watch("axios", &["1.14.0"]);
    assert_eq!(s.accuse(&bad, &owner, 1), Ok(()));
    assert_eq!(s.balance(&s.hunter), 1000 - FEE);
    assert_eq!(s.state("axios", &owner), (0, false, true));

    s.advance(WINDOW - 1);
    assert_eq!(s.settle(&bad, &owner), fails(Error::ChallengeOpen));
    for (_, record) in builds() {
        let foreign = s.refute(&bad, &owner, &record, &s.hunter);
        assert_eq!(
            foreign,
            fails(Error::InvalidBuildProof),
            "another package's record"
        );
    }
    s.advance(1);
    assert_eq!(s.settle(&bad, &owner), Ok(FEE));
    assert_eq!(s.balance(&s.hunter), 1000 + FEE);
    assert_eq!(s.state("axios", &owner), (1, true, false));
    assert_eq!(s.settle(&bad, &owner), fails(Error::ClaimNotFound));
}

#[test]
fn false_claim_costs_the_deposit_and_ends_the_caution() {
    for (release, record) in builds() {
        let s = Setup::real();
        let owner = s.watch(release.name, &["0.0.1"]);
        let defender = Address::generate(&s.e);
        assert_eq!(s.accuse(&release, &owner, 1), Ok(()));
        assert_eq!(s.state(release.name, &owner), (0, false, true));
        assert_eq!(s.refute(&release, &owner, &record, &defender), Ok(HALF));
        assert_eq!(s.state(release.name, &owner), (0, false, false));
        assert_eq!(s.balance(&defender), HALF);
        assert_eq!(s.pot(release.name, &owner), 500 + FEE - HALF);
        assert_eq!(s.balance(&s.hunter), 1000 - FEE);

        s.advance(WINDOW);
        assert_eq!(s.settle(&release, &owner), fails(Error::ClaimNotFound));
        let again = s.accuse(&release, &owner, 2);
        assert_eq!(again, fails(Error::NotReportable), "never accused twice");
    }
}

#[test]
fn the_record_wins_even_after_the_window() {
    let (release, record) = builds().remove(0);
    let s = Setup::real();
    let owner = s.watch(release.name, &["0.0.1"]);
    s.accuse(&release, &owner, 1).unwrap();
    s.advance(WINDOW * 2);
    assert_eq!(s.refute(&release, &owner, &record, &owner), Ok(HALF));
    assert_eq!(s.state(release.name, &owner), (0, false, false));
}

#[test]
fn releases_older_than_the_rule_cannot_be_accused() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.1"]);
    let result = s.accuse(&axios(), &owner, 1);
    assert_eq!(result, fails(Error::NotReportable));
}

#[test]
fn a_release_has_one_open_claim() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    s.accuse(&axios(), &owner, 1).unwrap();
    assert_eq!(s.accuse(&axios(), &owner, 2), fails(Error::ClaimPending));
    assert_eq!(s.balance(&s.hunter), 1000 - FEE);
}

#[test]
fn altered_signature_cannot_accuse() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let mut forged = axios();
    forged.signature[3] ^= 1;
    assert_eq!(s.accuse(&forged, &owner, 1), Err(Failure::Trap));
    assert_eq!(s.state("axios", &owner), (0, false, false));
    assert_eq!(s.balance(&s.hunter), 1000);
}

#[test]
fn the_two_rules_do_not_mix() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let bad = axios();
    assert_eq!(s.seal_and_report(&bad, &owner, 1), fails(Error::WrongMode));
    // The owner cannot silence a true claim by approving the hijacked release.
    let approval = s.client().try_approve(
        &s.b("axios"),
        &owner,
        &s.b(bad.version),
        &s.b(bad.integrity),
    );
    assert_eq!(flatten(approval), fails(Error::WrongMode));

    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.claim(&npm, "wallet", OWNER, &[]);
    let release = fake_release(&npm, "wallet", "1.0.1", 'x');
    assert_eq!(s.accuse(&release, &owner, 1), fails(Error::WrongMode));
}

#[test]
fn panic_locks_accounts_without_spending_the_bounty() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let (name, guard) = (s.b("axios"), Address::generate(&s.e));
    let panic = || flatten(s.client().try_panic(&name, &owner, &guard));
    assert_eq!(panic(), fails(Error::NotGuard));
    s.client().guards(&name, &owner, &vec![&s.e, guard.clone()]);
    assert_eq!(panic(), Ok(()));
    assert_eq!(s.e.auths()[0].0, guard);
    assert_eq!(s.state("axios", &owner), (1, true, false));
    assert_eq!(panic(), fails(Error::IncidentOpen), "no inflated count");
    assert_eq!(s.client().record(&name, &owner).pot, 500);

    s.accuse(&axios(), &owner, 1).unwrap();
    s.advance(WINDOW);
    assert_eq!(s.settle(&axios(), &owner), Ok(FEE));
    s.client().clear(&name, &owner);
    assert_eq!(s.state("axios", &owner), (2, false, false));
}

/// Whoever controls a package's own pipeline gets the right record. A claim cannot stop that thief,
/// a guard can: whatever is refuted afterwards, the lock stays until the owner closes it.
#[test]
fn a_refutation_does_not_lift_a_guards_lock() {
    for (release, record) in builds() {
        let s = Setup::real();
        let owner = s.watch(release.name, &["0.0.1"]);
        let (name, guard) = (s.b(release.name), Address::generate(&s.e));
        s.client().guards(&name, &owner, &vec![&s.e, guard.clone()]);
        s.accuse(&release, &owner, 1).unwrap();
        s.client().panic(&name, &owner, &guard);
        assert_eq!(s.state(release.name, &owner), (1, true, true));

        assert_eq!(s.refute(&release, &owner, &record, &owner), Ok(HALF));
        assert_eq!(s.state(release.name, &owner), (1, true, false));
        s.advance(WINDOW * 100);
        assert_eq!(s.state(release.name, &owner), (1, true, false));

        s.client().clear(&name, &owner);
        assert_eq!(s.state(release.name, &owner), (1, false, false));
    }
}
