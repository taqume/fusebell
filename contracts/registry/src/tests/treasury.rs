//! Where the money goes.
use super::fixtures::*;
use crate::Error;

const DAY: u64 = 86_400;

#[test]
fn owner_gets_the_bounty_back_after_the_notice() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let name = s.b("axios");
    let withdraw = || flatten(s.client().try_withdraw(&name, &owner));
    assert_eq!(withdraw(), fails(Error::NoticeRequired));
    s.client().leave(&name, &owner);
    s.advance(7 * DAY - 1);
    assert_eq!(withdraw(), fails(Error::NoticeRequired));
    s.advance(1);
    assert_eq!(withdraw(), Ok(500));
    assert_eq!(s.balance(&owner), 1000);
    assert_eq!(withdraw(), fails(Error::NoticeRequired), "notice is spent");
}

#[test]
fn bounty_cannot_leave_while_a_claim_or_incident_is_open() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let name = s.b("axios");
    let withdraw = || flatten(s.client().try_withdraw(&name, &owner));
    s.client().leave(&name, &owner);
    s.advance(7 * DAY);
    s.accuse(&axios(), &owner, 1).unwrap();
    assert_eq!(withdraw(), fails(Error::ClaimPending));
    s.advance(WINDOW);
    assert_eq!(s.settle(&axios(), &owner), Ok(FEE));
    assert_eq!(withdraw(), fails(Error::IncidentOpen));
    s.client().clear(&name, &owner);
    assert_eq!(withdraw(), Ok(500 - FEE));
}

#[test]
fn new_funds_need_a_new_notice() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let name = s.b("axios");
    s.client().leave(&name, &owner);
    s.advance(7 * DAY);
    s.client().fund(&name, &owner, &100);
    let result = flatten(s.client().try_withdraw(&name, &owner));
    assert_eq!(result, fails(Error::NoticeRequired));
}

#[test]
fn one_record_never_pays_from_another() {
    let s = Setup::real();
    let rich = s.watch("axios", &["1.14.0"]);
    let poor = s.watch("axios", &["1.14.0"]);
    let name = s.b("axios");
    s.client().leave(&name, &poor);
    s.advance(7 * DAY);
    s.client().withdraw(&name, &poor);

    s.accuse(&axios(), &poor, 1).unwrap();
    s.advance(WINDOW);
    assert_eq!(s.settle(&axios(), &poor), Ok(0));
    assert_eq!(s.balance(&s.hunter), 1000, "only the deposit comes back");
    assert_eq!(s.client().record(&name, &rich).pot, 500);
    assert_eq!(s.balance(&s.address), 500);
    assert_eq!(s.state("axios", &rich), (0, false, false));
}

#[test]
fn a_small_pot_pays_what_it_has() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let name = s.b("axios");
    s.client().leave(&name, &owner);
    s.advance(7 * DAY);
    s.client().withdraw(&name, &owner);
    s.client().fund(&name, &owner, &(FEE - 1));
    s.accuse(&axios(), &owner, 1).unwrap();
    s.advance(WINDOW);
    assert_eq!(s.settle(&axios(), &owner), Ok(FEE - 1));
    assert_eq!(s.balance(&s.address), 0);
}
