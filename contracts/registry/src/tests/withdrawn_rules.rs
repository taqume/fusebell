//! Ending things: a rule, a bounty, an approval.
use super::fixtures::*;
use crate::{Error, Release};
use soroban_sdk::{testutils::Address as _, vec, Address};

/// If Sigstore or npm changes a format, healthy releases can be accused and nobody can refute.
#[test]
fn a_retired_rule_takes_no_new_claim() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.watch("axios", &[]);
    let name = s.b("axios");
    let before = fake_release(&npm, "axios", "2.0.0", 'x');
    let after = fake_release(&npm, "axios", "2.0.1", 'x');
    s.accuse(&before, &owner, 1).unwrap();
    assert!(!s.client().record(&name, &owner).status.retired);
    s.client().retire(&name, &owner);
    assert!(s.client().record(&name, &owner).status.retired);
    assert_eq!(s.accuse(&after, &owner, 2), fails(Error::Retired));
    assert_eq!(
        flatten(s.client().try_retire(&name, &owner)),
        fails(Error::Retired)
    );

    // An open claim still ends as it would have.
    assert_eq!(s.state("axios", &owner), (0, false, true));
    s.advance(WINDOW);
    assert_eq!(s.settle(&before, &owner), Ok(FEE));
    s.client().clear(&name, &owner);
    assert!(s.client().record(&name, &owner).status.retired);
    assert_eq!(
        s.accuse(&after, &owner, 3),
        fails(Error::Retired),
        "for good"
    );

    // A guard needs no evidence, so the accounts can still be warned.
    let guard = Address::generate(&s.e);
    s.client().guards(&name, &owner, &vec![&s.e, guard.clone()]);
    s.client().panic(&name, &owner, &guard);
    assert_eq!(s.state("axios", &owner), (2, true, false));
}

#[test]
fn a_team_cannot_retire_the_rule_for_its_own_package() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.claim(&npm, "wallet", OWNER, &[]);
    let result = s.client().try_retire(&s.b("wallet"), &owner);
    assert_eq!(flatten(result), fails(Error::WrongMode));
}

/// An old notice must not let an advertised bounty vanish the moment a hijack is seen.
#[test]
fn a_withdrawal_notice_runs_out() {
    for (after, expected) in [
        (7 * DAY - 1, fails(Error::NoticeRequired)),
        (7 * DAY, Ok(500)),
        (14 * DAY - 1, Ok(500)),
        (14 * DAY, fails(Error::NoticeRequired)),
        (365 * DAY, fails(Error::NoticeRequired)),
    ] {
        let s = Setup::real();
        let owner = s.watch("axios", &[]);
        let name = s.b("axios");
        s.client().leave(&name, &owner);
        s.advance(after);
        let result = flatten(s.client().try_withdraw(&name, &owner));
        assert_eq!(result, expected, "{after}");
        if after >= 14 * DAY {
            s.client().leave(&name, &owner);
            s.advance(7 * DAY);
            assert_eq!(s.client().withdraw(&name, &owner), 500, "a new notice");
        }
    }
}

/// A rebuild approved by mistake must not turn a published release into an incident.
#[test]
fn an_approval_that_counts_is_not_replaced() {
    for (after, replaced) in [(LAG - 1, true), (LAG, false)] {
        let npm = FakeNpm::new(7);
        let s = Setup::with_key(npm.public_key());
        let owner = s.claim(&npm, "wallet", OWNER, &[]);
        let good = fake_release(&npm, "wallet", "1.0.1", 'x');
        let (name, version) = (s.b("wallet"), s.b("1.0.1"));
        let approve =
            |file: &str| flatten(s.client().try_approve(&name, &owner, &version, &s.b(file)));
        approve(good.integrity).unwrap();
        s.advance(after);
        if replaced {
            assert_eq!(approve(&integrity('y')), Ok(()));
            continue;
        }
        assert_eq!(approve(&integrity('y')), fails(Error::ApprovalCounts));
        assert_eq!(approve(good.integrity), Ok(()), "the same file is fine");
        assert_eq!(
            s.seal_and_report(&good, &owner, 1),
            fails(Error::NotReportable)
        );

        // On purpose it is possible, and the clock starts anew.
        s.client().revoke(&name, &owner, &version);
        assert_eq!(s.release_of(&good, &owner), None);
        let again = flatten(s.client().try_revoke(&name, &owner, &version));
        assert_eq!(again, fails(Error::NotApproved));
        assert_eq!(approve(&integrity('y')), Ok(()));
        assert_eq!(s.seal_and_report(&good, &owner, 2), Ok(FEE));
        let closed = flatten(s.client().try_revoke(&name, &owner, &version));
        assert_eq!(closed, fails(Error::NotApproved), "a violation stays");
        assert_eq!(s.release_of(&good, &owner), Some(Release::Violation));
    }
}

#[test]
fn the_registry_is_never_paid_by_itself() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.claim(&npm, "wallet", OWNER, &[]);
    let bad = fake_release(&npm, "wallet", "1.0.1", 'x');
    s.seal(&bad, &owner, &s.address, 1);
    s.advance(5);
    let answer = s.report(&bad, &owner, &s.address, 1, 0, None);
    assert_eq!(answer, fails(Error::InvalidReceiver));

    let s = Setup::real();
    let (release, record) = builds().swap_remove(0);
    let owner = s.watch(release.name, &[]);
    s.accuse(&release, &owner, 1).unwrap();
    let answer = s.refute(&release, &owner, &record, &s.address);
    assert_eq!(answer, fails(Error::InvalidReceiver));
    assert_eq!(s.balance(&s.address), s.pot(release.name, &owner) + FEE);
}
