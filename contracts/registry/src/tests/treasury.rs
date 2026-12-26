//! Where the money goes.
use super::{fixtures::*, std};
use crate::{Error, RegistryClient};
use soroban_sdk::{contract, contractimpl, testutils::Address as _, vec, Address, Bytes, Env, Vec};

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

#[test]
fn a_hunter_who_cannot_be_paid_blocks_nobody() {
    let s = Setup::real();
    let owner = s.watch("axios", &["1.14.0"]);
    let name = s.b("axios");
    s.client().leave(&name, &owner);
    s.accuse(&axios(), &owner, 1).unwrap();
    s.freeze(&s.hunter, true);
    s.advance(7 * DAY);
    assert_eq!(s.settle(&axios(), &owner), Ok(0), "nothing arrived");
    assert_eq!(s.state("axios", &owner), (1, true, false));
    s.client().clear(&name, &owner);
    assert_eq!(s.client().withdraw(&name, &owner), 500 - FEE);

    // The money waits for its hunter, and only for them.
    assert_eq!(s.client().owed(&s.hunter), 2 * FEE);
    assert_eq!(s.balance(&s.address), 2 * FEE);
    let collect = |hunter: &Address| flatten(s.client().try_collect(hunter));
    assert_eq!(collect(&owner), fails(Error::NothingOwed));
    assert!(collect(&s.hunter).is_err(), "still frozen");
    s.freeze(&s.hunter, false);
    assert_eq!(collect(&s.hunter), Ok(2 * FEE));
    assert_eq!(s.balance(&s.hunter), 1000 + FEE);
    assert_eq!(collect(&s.hunter), fails(Error::NothingOwed));
}

/// A dependency with its healthy release and the build record that refutes a claim about it.
fn healthy(s: &Setup) -> (Signed, std::vec::Vec<&'static str>, Address) {
    let (release, record) = builds().swap_remove(0);
    let owner = s.watch(release.name, &["0.0.1"]);
    (release, record, owner)
}

#[test]
fn whoever_refutes_their_own_false_claim_still_loses_half() {
    let s = Setup::real();
    let (release, record, owner) = healthy(&s);
    s.accuse(&release, &owner, 1).unwrap();
    assert_eq!(s.refute(&release, &owner, &record, &s.hunter), Ok(HALF));
    assert_eq!(s.balance(&s.hunter), 1000 - (FEE - HALF));
    assert_eq!(s.pot(release.name, &owner), 500 + FEE - HALF);
    assert_eq!(s.balance(&s.address), 500 + FEE - HALF);
}

#[test]
fn an_odd_deposit_leaves_its_last_unit_in_the_bounty() {
    for (fee, paid, kept) in [(101, 50, 51), (3, 1, 2), (1, 0, 1)] {
        let s = Setup::real();
        let (release, record) = builds().swap_remove(0);
        let owner = s.watch_for(fee, repository(release.name), release.name, &["0.0.1"]);
        s.accuse(&release, &owner, 1).unwrap();
        let bringer = Address::generate(&s.e);
        assert_eq!(s.refute(&release, &owner, &record, &bringer), Ok(paid));
        assert_eq!(s.balance(&bringer), paid);
        assert_eq!(s.pot(release.name, &owner), 500 + kept);
        assert_eq!(s.balance(&s.address), 500 + kept);
    }
}

/// `fund` cancels a notice. A stranger with a false claim must not be able to.
#[test]
fn a_refuted_claim_does_not_delay_a_withdrawal() {
    let s = Setup::real();
    let (release, record, owner) = healthy(&s);
    let name = s.b(release.name);
    s.client().leave(&name, &owner);
    let since = s.client().record(&name, &owner).leaving;
    s.advance(7 * DAY - 10);
    s.accuse(&release, &owner, 1).unwrap();
    s.refute(&release, &owner, &record, &s.hunter).unwrap();
    assert_eq!(s.client().record(&name, &owner).leaving, since);
    s.advance(5);
    let withdrawn = flatten(s.client().try_withdraw(&name, &owner));
    assert_eq!(withdrawn, Ok(500 + FEE - HALF));
    assert_eq!(s.balance(&s.address), 0);
}

#[test]
fn half_a_deposit_can_pay_for_a_real_incident() {
    let s = Setup::real();
    let (release, record, owner) = healthy(&s);
    let name = s.b(release.name);
    s.client().leave(&name, &owner);
    s.advance(7 * DAY);
    s.client().withdraw(&name, &owner);
    s.accuse(&release, &owner, 1).unwrap();
    s.refute(&release, &owner, &record, &owner).unwrap();
    assert_eq!(s.pot(release.name, &owner), FEE - HALF);

    // Nobody shows a record for this one, so it stands.
    let (other, _) = builds().pop().unwrap();
    assert_eq!(other.name, release.name);
    s.accuse(&other, &owner, 2).unwrap();
    s.advance(WINDOW);
    assert_eq!(s.settle(&other, &owner), Ok(FEE - HALF));
    assert_eq!(s.balance(&s.address), 0);
}

#[test]
fn a_refutation_that_cannot_be_paid_changes_nothing() {
    let s = Setup::real();
    let (release, record, owner) = healthy(&s);
    s.accuse(&release, &owner, 1).unwrap();
    s.freeze(&s.hunter, true);
    let refused = s.refute(&release, &owner, &record, &s.hunter);
    assert!(refused.is_err());
    assert_eq!(s.state(release.name, &owner), (0, false, true));
    assert_eq!(s.pot(release.name, &owner), 500);
    assert_eq!(s.refute(&release, &owner, &record, &owner), Ok(HALF));
}

/// The record is public once it is on its way. A copy sent first earns half, the original nothing.
#[test]
fn a_copied_refutation_earns_half_once() {
    let s = Setup::real();
    let (release, record, owner) = healthy(&s);
    s.accuse(&release, &owner, 1).unwrap();
    assert_eq!(s.refute(&release, &owner, &record, &s.hunter), Ok(HALF));
    let original = s.refute(&release, &owner, &record, &owner);
    assert_eq!(original, fails(Error::ClaimNotFound));
    assert_eq!(s.balance(&s.address), 500 + FEE - HALF);
}

/// Calls itself through other contracts, so that `settle` starts close to the network's limit.
#[contract]
struct Diver;

#[contractimpl]
impl Diver {
    pub fn dive(
        e: Env,
        mut below: Vec<Address>,
        registry: Address,
        name: Bytes,
        owner: Address,
        version: Bytes,
    ) {
        match below.pop_front() {
            Some(next) => {
                DiverClient::new(&e, &next).dive(&below, &registry, &name, &owner, &version)
            }
            None => {
                RegistryClient::new(&e, &registry).settle(&name, &owner, &version);
            }
        }
    }
}

/// A contract can catch the error of a call that nests too deeply. Whoever settles from there
/// must not be able to cost the hunter anything.
#[test]
fn the_caller_of_settle_cannot_take_the_hunters_money() {
    // A hundred nested calls need more stack than a test usually has.
    let test = std::thread::Builder::new().stack_size(256 << 20);
    test.spawn(settle_from_every_depth).unwrap().join().unwrap();
}

fn settle_from_every_depth() {
    let (mut settled, mut withheld) = (0, 0);
    for depth in 94..=99 {
        let s = Setup::real();
        let owner = s.watch("axios", &["1.14.0"]);
        s.accuse(&axios(), &owner, 1).unwrap();
        s.advance(WINDOW);
        let mut below = vec![&s.e];
        for _ in 0..depth {
            below.push_back(s.e.register(Diver, ()));
        }
        let first = below.pop_front_unchecked();
        let (name, version) = (s.b("axios"), s.b("1.14.1"));
        let _ =
            DiverClient::new(&s.e, &first).try_dive(&below, &s.address, &name, &owner, &version);

        let owed = s.client().owed(&s.hunter);
        let (count, _, pending) = s.state("axios", &owner);
        if pending {
            assert_eq!((count, owed), (0, 0), "nothing happened at depth {depth}");
            assert_eq!(s.settle(&axios(), &owner), Ok(FEE));
        } else if owed > 0 {
            withheld += 1;
            assert_eq!(s.client().collect(&s.hunter), 2 * FEE);
        } else {
            settled += 1;
        }
        assert_eq!(s.balance(&s.hunter), 1000 + FEE);
        assert_eq!(s.client().record(&name, &owner).pot, 500 - FEE);
    }
    assert!(
        settled > 0 && withheld > 0,
        "{settled} settled, {withheld} withheld"
    );
}
