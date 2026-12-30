//! Random sequences of calls. After every one, the registry holds exactly what it owes.
use super::{
    fixtures::*,
    std::{cell::RefCell, collections::BTreeMap, format, string::ToString, vec, vec::Vec},
};
use crate::{evidence, storage};
use proptest::{
    collection::vec as sequence_of,
    prelude::{Just, Strategy},
    prop_assert_eq, prop_oneof,
    test_runner::{Config, RngSeed, TestCaseError, TestRunner},
};
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig},
    Address, Env,
};

const CASES: u32 = 64;
const STEPS: usize = 60;
const HUNTERS: usize = 2;
/// One package of the team and two dependencies. Release 0 of a dependency is a healthy one.
const RECORDS: usize = 3;
const RELEASES: usize = 5;

#[derive(Clone, Copy, Debug)]
enum Step {
    Fund(usize, i128),
    Leave(usize),
    Withdraw(usize),
    Clear(usize),
    /// `report` for the team's own package, `accuse` for a dependency.
    Prove(usize, usize, usize),
    /// Only the healthy release has a publish record to show.
    Refute(usize, usize),
    /// The first claim of this record that can be settled.
    Settle(usize),
    /// The hunter makes room for the money first.
    Collect(usize),
    /// From now on this hunter cannot be paid.
    Freeze(usize),
    Wait(u64),
    /// Shows the healthy release's build before anyone accuses it.
    RecordBuild(usize),
    Retire(usize),
    /// Approves a release of the team's own package.
    Approve(usize),
    Revoke(usize),
}

fn any_step() -> impl Strategy<Value = Step> {
    let (hunter, release) = (0..HUNTERS, 0..RELEASES);
    let approved = release.clone();
    // Only a dependency has claims, and the team's account cannot hold this money.
    let dependency = 1..RECORDS;
    prop_oneof![
        1 => (dependency.clone(), 1..400i128).prop_map(|(r, amount)| Step::Fund(r, amount)),
        3 => dependency.clone().prop_map(Step::Leave),
        4 => dependency.clone().prop_map(Step::Withdraw),
        4 => (0..RECORDS).prop_map(Step::Clear),
        8 => (0..RECORDS, release, hunter.clone())
            .prop_map(|(r, release, h)| Step::Prove(r, release, h)),
        5 => (dependency.clone(), hunter.clone()).prop_map(|(r, h)| Step::Refute(r, h)),
        6 => dependency.clone().prop_map(Step::Settle),
        1 => dependency.clone().prop_map(Step::RecordBuild),
        1 => dependency.prop_map(Step::Retire),
        2 => approved.clone().prop_map(Step::Approve),
        1 => approved.prop_map(Step::Revoke),
        4 => hunter.clone().prop_map(Step::Collect),
        3 => hunter.prop_map(Step::Freeze),
        6 => prop_oneof![Just(WINDOW), Just(7 * 86_400)].prop_map(Step::Wait),
    ]
}

struct Package {
    owner: Address,
    releases: Vec<Signed>,
}

struct World {
    s: Setup,
    packages: Vec<Package>,
    hunters: Vec<Address>,
    proof: Vec<&'static str>,
}

impl World {
    fn new() -> Self {
        let npm = FakeNpm::new(1);
        let quiet = EnvTestConfig {
            capture_snapshot_at_drop: false,
        };
        let s = Setup::deploy(Env::new_with_config(quiet), npm.public_key());
        let (healthy, proof) = builds().swap_remove(0);
        let releases = |name| -> Vec<Signed> {
            let fake = |i: usize| {
                let letter = char::from(b'a' + i as u8);
                fake_release(&npm, name, &format!("9.0.{i}"), letter)
            };
            (0..RELEASES).map(fake).collect()
        };
        // The same file and publish record, under a signature this registry accepts.
        let signature = npm.sign(healthy.name, healthy.version, healthy.integrity);
        let genuine = Signed {
            signature,
            ..healthy
        };

        let mut packages = vec![Package {
            owner: s.claim(&npm, "wallet", OWNER, &[]),
            releases: releases("wallet"),
        }];
        for _ in 1..RECORDS {
            let mut releases = releases(healthy.name);
            releases[0] = genuine;
            packages.push(Package {
                owner: s.watch(healthy.name, &[]),
                releases,
            });
        }
        let hunters = vec![s.hunter.clone(), Address::generate(&s.e)];
        s.mint(&hunters[1], 1000);
        World {
            s,
            packages,
            hunters,
            proof,
        }
    }

    /// Whether the call went through. Refused calls belong to the test as well.
    fn take(&self, step: Step) -> bool {
        let (s, client) = (&self.s, self.s.client());
        let record = |r: usize| {
            let package = &self.packages[r];
            (s.b(package.releases[0].name), &package.owner)
        };
        match step {
            Step::Fund(r, amount) => {
                let (name, owner) = record(r);
                flatten(client.try_fund(&name, owner, &amount)).is_ok()
            }
            Step::Leave(r) => {
                let (name, owner) = record(r);
                flatten(client.try_leave(&name, owner)).is_ok()
            }
            Step::Withdraw(r) => {
                let (name, owner) = record(r);
                flatten(client.try_withdraw(&name, owner)).is_ok()
            }
            Step::Clear(r) => {
                let (name, owner) = record(r);
                flatten(client.try_clear(&name, owner)).is_ok()
            }
            Step::Prove(r, release, h) => {
                let Package { owner, releases } = &self.packages[r];
                let (release, hunter) = (&releases[release], &self.hunters[h]);
                s.seal(release, owner, hunter, 1);
                s.advance(5);
                if r == 0 {
                    s.report(release, owner, hunter, 1, 0, None).is_ok()
                } else {
                    s.accuse_as(release, owner, hunter, 1).is_ok()
                }
            }
            Step::Refute(r, h) => {
                let Package { owner, releases } = &self.packages[r];
                s.refute(&releases[0], owner, &self.proof, &self.hunters[h])
                    .is_ok()
            }
            Step::Settle(r) => {
                let Package { owner, releases } = &self.packages[r];
                releases.iter().any(|r| s.settle(r, owner).is_ok())
            }
            Step::Collect(h) => {
                s.freeze(&self.hunters[h], false);
                flatten(client.try_collect(&self.hunters[h])).is_ok()
            }
            Step::Freeze(h) => {
                s.freeze(&self.hunters[h], true);
                true
            }
            Step::Wait(seconds) => {
                s.advance(seconds);
                true
            }
            Step::RecordBuild(r) => {
                let Package { owner, releases } = &self.packages[r];
                let proof = build_proof(&s.e, &self.proof);
                s.record_build(&releases[0], owner, &proof).is_ok()
            }
            Step::Retire(r) => {
                let (name, owner) = record(r);
                flatten(client.try_retire(&name, owner)).is_ok()
            }
            Step::Approve(release) => {
                let (name, owner) = record(0);
                let release = &self.packages[0].releases[release];
                let (version, file) = (s.b(release.version), s.b(release.integrity));
                flatten(client.try_approve(&name, owner, &version, &file)).is_ok()
            }
            Step::Revoke(release) => {
                let (name, owner) = record(0);
                let version = s.b(self.packages[0].releases[release].version);
                flatten(client.try_revoke(&name, owner, &version)).is_ok()
            }
        }
    }

    /// Bounties, deposits of open claims, and payments that wait for `collect`.
    fn owes(&self) -> Result<i128, TestCaseError> {
        let e = &self.s.e;
        e.as_contract(&self.s.address, || {
            let mut total: i128 = self.hunters.iter().map(|h| storage::owed(e, h)).sum();
            for Package { owner, releases } in &self.packages {
                let id = evidence::record_id(e, &self.s.b(releases[0].name), owner);
                let claims: Vec<_> = releases
                    .iter()
                    .filter_map(|r| storage::claim(e, &id, &self.s.b(r.version)))
                    .collect();
                let pending = storage::status(e, &id).unwrap().pending;
                prop_assert_eq!(pending as usize, claims.len());
                total += storage::pot(e, &id);
                total += claims.iter().map(|claim| claim.deposit).sum::<i128>();
            }
            Ok(total)
        })
    }

    /// All money of the test, wherever it is. The team's own account holds none.
    fn supply(&self) -> i128 {
        let owners = self.packages[1..].iter().map(|p| &p.owner);
        let accounts = owners.chain(&self.hunters).chain([&self.s.address]);
        accounts.map(|account| self.s.balance(account)).sum()
    }
}

#[test]
fn the_registry_always_holds_what_it_owes() {
    let accepted = RefCell::new(BTreeMap::new());
    let mut config = Config {
        cases: CASES,
        failure_persistence: None,
        ..Config::default()
    };
    // The same sequences on every run. Set PROPTEST_RNG_SEED to a number to try others.
    if config.rng_seed == RngSeed::Random {
        config.rng_seed = RngSeed::Fixed(1);
    }
    let result =
        TestRunner::new(config).run(&sequence_of(any_step(), STEPS / 2..=STEPS), |steps| {
            let world = World::new();
            let supply = world.supply();
            for step in steps {
                if world.take(step) {
                    let kind = format!("{step:?}").split('(').next().unwrap().to_string();
                    *accepted.borrow_mut().entry(kind).or_insert(0) += 1;
                }
                prop_assert_eq!(world.s.balance(&world.s.address), world.owes()?);
                prop_assert_eq!(world.supply(), supply);
            }
            Ok(())
        });
    if let Err(failure) = result {
        panic!("{failure}");
    }
    // The sequences prove nothing about a call that never went through.
    let accepted = accepted.into_inner();
    assert_eq!(accepted.len(), 14, "{accepted:?}");
}
