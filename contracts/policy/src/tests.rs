//! The policy inside a real OpenZeppelin account, with a registry the test controls.
extern crate std;

use ed25519_dalek::{Signer as _, SigningKey};
use soroban_sdk::{
    auth::CustomAccountInterface,
    contract, contractimpl,
    crypto::Hash,
    map,
    testutils::{Address as _, Ledger, MuxedAddress as _},
    vec, IntoVal, Map, String,
};
use stellar_accounts::{
    smart_account::{
        self, AuthDigestPreimage, AuthPayload, ContextRuleType, SmartAccount, SmartAccountError,
    },
    verifiers::{ed25519, Verifier},
};

use super::*;

#[contract]
struct TestVerifier;

#[contractimpl]
impl Verifier for TestVerifier {
    type KeyData = BytesN<32>;
    type SigData = BytesN<64>;

    fn verify(e: &Env, hash: Bytes, key: BytesN<32>, signature: BytesN<64>) -> bool {
        ed25519::verify(e, &hash, &key, &signature)
    }

    fn canonicalize_key(e: &Env, key: BytesN<32>) -> Bytes {
        ed25519::canonicalize_key(e, &key)
    }

    fn batch_canonicalize_key(e: &Env, keys: Vec<BytesN<32>>) -> Vec<Bytes> {
        ed25519::batch_canonicalize_key(e, &keys)
    }
}

/// Answers `state` with whatever the test stored for a package and owner.
#[contract]
struct TestRegistry;

#[contractimpl]
impl TestRegistry {
    pub fn set(e: Env, name: Bytes, owner: Address, state: (u32, bool, bool)) {
        e.storage().persistent().set(&(name, owner), &state);
    }

    pub fn state(e: Env, name: Bytes, owner: Address) -> (u32, bool, bool) {
        e.storage().persistent().get(&(name, owner)).unwrap()
    }
}

#[contract]
struct TestAccount;

#[contractimpl]
impl TestAccount {
    pub fn __constructor(e: &Env, signers: Vec<Signer>, policies: Map<Address, Val>) {
        let name = String::from_str(e, "main");
        smart_account::add_context_rule(
            e,
            &ContextRuleType::Default,
            &name,
            None,
            &signers,
            &policies,
        );
    }
}

#[contractimpl]
impl CustomAccountInterface for TestAccount {
    type Error = SmartAccountError;
    type Signature = AuthPayload;

    fn __check_auth(
        e: Env,
        payload: Hash<32>,
        signatures: AuthPayload,
        contexts: Vec<Context>,
    ) -> Result<(), SmartAccountError> {
        smart_account::do_check_auth(&e, &payload, &signatures, &contexts)
    }
}

#[contractimpl(contracttrait)]
impl SmartAccount for TestAccount {}

const LIMIT: i128 = 100;
const RULE: u32 = 0;

struct Setup {
    e: Env,
    account: Address,
    registry: Address,
    policy: Address,
    verifier: Address,
    token: Address,
    owner: Address,
    saved: Address,
    stranger: Address,
    phone: SigningKey,
    laptop: SigningKey,
}

impl Setup {
    fn new() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_timestamp(1_000_000);
        let new_address = || Address::generate(&e);
        let mut s = Setup {
            account: new_address(),
            registry: e.register(TestRegistry, ()),
            policy: e.register(FusebellPolicy, ()),
            verifier: e.register(TestVerifier, ()),
            token: new_address(),
            owner: new_address(),
            saved: new_address(),
            stranger: new_address(),
            phone: SigningKey::from_bytes(&[1; 32]),
            laptop: SigningKey::from_bytes(&[2; 32]),
            e: e.clone(),
        };
        s.set_state("axios", (0, false, false));
        s.set_state("wallet-sdk", (0, false, false));
        let signers = vec![&e, s.signer(&s.phone), s.signer(&s.laptop)];
        s.account = s.deploy(signers, s.default_settings());
        s.advance(1);
        s
    }

    fn deploy(&self, signers: Vec<Signer>, settings: Settings) -> Address {
        let e = &self.e;
        let settings: Val = settings.into_val(e);
        let policies = map![e, (self.policy.clone(), settings)];
        e.register(TestAccount, (signers, policies))
    }

    fn default_settings(&self) -> Settings {
        let e = &self.e;
        let package = |name: &str| WatchedPackage {
            name: Bytes::from_slice(e, name.as_bytes()),
            owner: self.owner.clone(),
        };
        Settings {
            registry: self.registry.clone(),
            packages: vec![e, package("axios"), package("wallet-sdk")],
            token: self.token.clone(),
            recipients: vec![e, recipient_id(e, &self.saved.clone().into())],
            daily_limit: LIMIT,
            queue_delay: DAY,
        }
    }

    fn client(&self) -> FusebellPolicyClient<'_> {
        FusebellPolicyClient::new(&self.e, &self.policy)
    }

    fn signer(&self, key: &SigningKey) -> Signer {
        let public = Bytes::from_array(&self.e, key.verifying_key().as_bytes());
        Signer::External(self.verifier.clone(), public)
    }

    fn set_state(&self, package: &str, state: (u32, bool, bool)) {
        let name = Bytes::from_slice(&self.e, package.as_bytes());
        TestRegistryClient::new(&self.e, &self.registry).set(&name, &self.owner, &state);
    }

    fn advance(&self, seconds: u64) {
        self.e.ledger().with_mut(|l| l.timestamp += seconds);
    }

    fn call(&self, contract: &Address, function: &str, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name: Symbol::new(&self.e, function),
            args,
        })
    }

    /// Runs the account's real authorization for these calls.
    fn authorize(&self, keys: &[&SigningKey], calls: Vec<Context>) -> bool {
        self.authorize_under(RULE, keys, calls)
    }

    /// Whoever signs also names the rule that the account applies.
    fn authorize_under(&self, rule: u32, keys: &[&SigningKey], calls: Vec<Context>) -> bool {
        let e = &self.e;
        let signature_payload = BytesN::from_array(e, &[9; 32]);
        let context_rule_ids = Vec::from_iter(e, calls.iter().map(|_| rule));
        let digest = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload: signature_payload.clone(),
            context_rule_ids: context_rule_ids.clone(),
        }
        .digest(e)
        .to_array();
        let mut signers = Map::new(e);
        for key in keys {
            let signature = Bytes::from_array(e, &key.sign(&digest).to_bytes());
            signers.set(self.signer(key), signature);
        }
        let payload = AuthPayload {
            signers,
            context_rule_ids,
        };
        e.try_invoke_contract_check_auth::<SmartAccountError>(
            &self.account,
            &signature_payload,
            payload.into_val(e),
            &calls,
        )
        .is_ok()
    }

    fn try_call(&self, keys: &[&SigningKey], contract: &Address, f: &str, args: Vec<Val>) -> bool {
        self.authorize(keys, vec![&self.e, self.call(contract, f, args)])
    }

    fn transfer(&self, to: impl IntoVal<Env, Val>, amount: i128) -> Context {
        let e = &self.e;
        let args = vec![
            e,
            self.account.into_val(e),
            to.into_val(e),
            amount.into_val(e),
        ];
        self.call(&self.token, "transfer", args)
    }

    fn pay_alone(&self, to: &Address, amount: i128) -> bool {
        self.authorize(&[&self.phone], vec![&self.e, self.transfer(to, amount)])
    }

    fn pay_together(&self, to: &Address, amount: i128) -> bool {
        let keys = [&self.phone, &self.laptop];
        self.authorize(&keys, vec![&self.e, self.transfer(to, amount)])
    }

    fn queue(&self, to: &Address, amount: i128) {
        self.client().queue(&self.account, &RULE, to, &amount);
    }

    fn renew(&self) {
        self.client().renew(&self.account, &RULE);
    }
}

#[test]
fn daily_limit_and_queue() {
    let s = Setup::new();
    assert!(s.pay_alone(&s.stranger, 60));
    assert!(!s.pay_alone(&s.stranger, 60), "small steps add up");
    assert!(s.pay_alone(&s.saved, 9000));
    assert!(s.pay_together(&s.stranger, 9000));

    assert!(!s.pay_alone(&s.stranger, 4000));
    s.queue(&s.stranger, 4000);
    s.advance(DAY - 1);
    assert!(!s.pay_alone(&s.stranger, 4000));
    s.advance(1);
    assert!(!s.pay_alone(&s.stranger, 4001), "another amount");
    assert!(!s.pay_alone(&s.token, 4000), "another recipient");
    assert!(s.pay_alone(&s.stranger, 4000));
    assert!(!s.pay_alone(&s.stranger, 4000), "a queued payment is spent");
    assert!(
        s.pay_alone(&s.stranger, 100),
        "the limit is back after a day"
    );
}

#[test]
fn many_transfers_in_one_transaction_share_the_limit() {
    let s = Setup::new();
    let three = |amount| {
        let transfer = s.transfer(&s.stranger, amount);
        vec![&s.e, transfer.clone(), transfer.clone(), transfer]
    };
    assert!(!s.authorize(&[&s.phone], three(40)));
    assert!(s.authorize(&[&s.phone], three(33)));
    assert!(!s.pay_alone(&s.stranger, 2));
}

#[test]
fn negative_and_huge_amounts_do_not_bend_the_limit() {
    let s = Setup::new();
    let queued = s.client().try_queue(&s.account, &RULE, &s.stranger, &-1);
    assert!(queued.is_err());
    assert!(!s.pay_alone(&s.stranger, -1));
    assert!(!s.pay_alone(&s.stranger, i128::MAX));
    assert!(s.pay_alone(&s.stranger, LIMIT));
    assert!(!s.pay_alone(&s.stranger, i128::MAX));
}

#[test]
fn incident_stops_a_waiting_theft() {
    let s = Setup::new();
    s.queue(&s.stranger, 4000);
    s.advance(DAY);
    // One of two watched packages is enough.
    s.set_state("wallet-sdk", (1, true, false));
    assert!(!s.pay_alone(&s.stranger, 4000));
    assert!(!s.pay_alone(&s.stranger, 1), "the daily limit closes too");
    assert!(s.pay_alone(&s.saved, 800), "saved rent still goes out");
    assert!(s.pay_together(&s.stranger, 4000));
}

#[test]
fn an_account_created_during_an_incident_starts_locked() {
    let mut s = Setup::new();
    s.set_state("wallet-sdk", (1, true, false));
    let signers = vec![&s.e, s.signer(&s.phone), s.signer(&s.laptop)];
    s.account = s.deploy(signers, s.default_settings());
    assert!(!s.pay_alone(&s.stranger, 1));
    assert!(s.pay_alone(&s.saved, 1));
    assert!(s.pay_together(&s.stranger, 1));
    // The owner knew about this incident, so its end is enough.
    s.set_state("wallet-sdk", (1, false, false));
    assert!(s.pay_alone(&s.stranger, 1));
}

#[test]
fn open_claim_asks_for_the_second_device() {
    let s = Setup::new();
    s.set_state("axios", (0, false, true));
    assert!(!s.pay_alone(&s.stranger, 1));
    assert!(s.pay_alone(&s.saved, 800));
    assert!(s.pay_together(&s.stranger, 9));
    s.set_state("axios", (0, false, false));
    assert!(
        s.pay_alone(&s.stranger, 1),
        "a refuted claim leaves no trace"
    );
}

#[test]
fn only_the_owner_unlocks_and_only_after_the_incident() {
    let s = Setup::new();
    s.set_state("axios", (1, true, false));
    assert!(s.client().try_renew(&s.account, &RULE).is_err());
    s.set_state("axios", (1, false, false));
    s.advance(400 * DAY);
    assert!(
        !s.pay_alone(&s.stranger, 1),
        "neither team nor time unlocks"
    );
    s.renew();
    assert!(s.pay_alone(&s.stranger, 1));
    s.set_state("axios", (2, true, false));
    assert!(!s.pay_alone(&s.stranger, 1), "a new incident locks again");
}

#[test]
fn payments_queued_before_a_renewal_are_void() {
    let s = Setup::new();
    s.queue(&s.stranger, 4000);
    s.set_state("axios", (1, false, false));
    s.advance(DAY);
    // Queued while locked, just before the owner unlocks.
    s.queue(&s.token, 4000);
    s.renew();
    s.advance(DAY);
    assert!(!s.pay_alone(&s.stranger, 4000));
    assert!(!s.pay_alone(&s.token, 4000));
    s.queue(&s.stranger, 4000);
    s.advance(DAY);
    assert!(s.pay_alone(&s.stranger, 4000));
}

#[test]
fn one_stolen_key_changes_no_setting() {
    let s = Setup::new();
    let forbidden = [
        (&s.account, "remove_policy"),
        (&s.account, "add_signer"),
        (&s.account, "remove_signer"),
        (&s.account, "add_context_rule"),
        (&s.account, "execute"),
        (&s.token, "approve"),
        (&s.token, "burn"),
        (&s.policy, "save_recipient"),
        (&s.policy, "renew"),
        (&s.stranger, "swap"),
        (&s.stranger, "transfer"),
    ];
    for state in [(0, false, false), (1, true, false)] {
        s.set_state("axios", state);
        for (contract, function) in forbidden {
            let call = |keys: &[&SigningKey]| s.try_call(keys, contract, function, vec![&s.e]);
            assert!(!call(&[&s.phone]), "{function}");
            assert!(call(&[&s.phone, &s.laptop]), "{function}");
        }
    }
    let foreign = SigningKey::from_bytes(&[3; 32]);
    let payment = vec![&s.e, s.transfer(&s.saved, 1)];
    assert!(!s.authorize(&[&foreign], payment.clone()));
    assert!(!s.authorize(&[], payment));
}

/// The account applies the rule that the signer names. `checkOtherRules` in packages/core therefore
/// reads all of them before an account subscribes.
#[test]
fn the_policy_guards_the_rule_it_is_on() {
    let s = Setup::new();
    let e = &s.e;
    let account = TestAccountClient::new(e, &s.account);
    let one_key = vec![e, s.signer(&s.phone)];
    let add_rule = |kind: &ContextRuleType, signers: &Vec<Signer>, policies: &Map<Address, Val>| {
        let name = String::from_str(e, "other");
        account
            .add_context_rule(kind, &name, &None, signers, policies)
            .id
    };
    let theft = || vec![e, s.transfer(&s.stranger, 9000)];
    let alone = |rule: u32, calls: Vec<Context>| s.authorize_under(rule, &[&s.phone], calls);
    assert!(!alone(RULE, theft()));

    let default = add_rule(&ContextRuleType::Default, &one_key, &Map::new(e));
    let token = ContextRuleType::CallContract(s.token.clone());
    let token = add_rule(&token, &one_key, &Map::new(e));
    assert!(alone(default, theft()));
    assert!(alone(token, theft()));

    // Such a rule for the account or the policy pays in two steps: it lifts the protection first.
    let own = ContextRuleType::CallContract(s.account.clone());
    let own = add_rule(&own, &one_key, &Map::new(e));
    let orders = ContextRuleType::CallContract(s.policy.clone());
    let orders = add_rule(&orders, &one_key, &Map::new(e));
    let lift = |rule, contract, function| alone(rule, vec![e, s.call(contract, function, vec![e])]);
    assert!(lift(own, &s.account, "remove_policy"));
    assert!(lift(orders, &s.policy, "set_limit"));
    assert!(!alone(own, theft()));
    assert!(!alone(orders, theft()));

    // With the policy, or with both keys and no policy, another rule is as safe as the first.
    let both = vec![e, s.signer(&s.phone), s.signer(&s.laptop)];
    let settings: Val = s.default_settings().into_val(e);
    let policies = map![e, (s.policy.clone(), settings)];
    let guarded = add_rule(&ContextRuleType::Default, &both, &policies);
    let strict = add_rule(&ContextRuleType::Default, &both, &Map::new(e));
    assert!(!alone(guarded, theft()));
    assert!(!alone(strict, theft()));
}

/// Two of three signers remove a lost device and add its successor, also during an incident.
#[test]
fn a_backup_signer_replaces_a_lost_device() {
    let mut s = Setup::new();
    let backup = SigningKey::from_bytes(&[4; 32]);
    let new_laptop = SigningKey::from_bytes(&[5; 32]);
    let signers = [&s.phone, &s.laptop, &backup].map(|key| s.signer(key));
    s.account = s.deploy(Vec::from_array(&s.e, signers), s.default_settings());
    s.set_state("axios", (1, true, false));

    let account = TestAccountClient::new(&s.e, &s.account);
    let rule = account.get_context_rule(&RULE);
    let position = rule.signers.first_index_of(s.signer(&s.laptop)).unwrap();
    let lost = rule.signer_ids.get(position).unwrap();
    let replace = |keys: &[&SigningKey]| {
        let removal = vec![&s.e, RULE.into_val(&s.e), lost.into_val(&s.e)];
        let addition = vec![
            &s.e,
            RULE.into_val(&s.e),
            s.signer(&new_laptop).into_val(&s.e),
        ];
        s.try_call(keys, &s.account, "remove_signer", removal)
            && s.try_call(keys, &s.account, "add_signer", addition)
    };
    assert!(!replace(&[&s.phone]), "one device cannot");
    assert!(!replace(&[&s.laptop]), "nor can whoever finds the lost one");
    assert!(replace(&[&s.phone, &backup]));
    account.remove_signer(&RULE, &lost);
    account.add_signer(&RULE, &s.signer(&new_laptop));

    let payment = || vec![&s.e, s.transfer(&s.stranger, 9000)];
    assert!(!s.authorize(&[&s.laptop, &s.phone], payment()), "it is out");
    assert!(!s.pay_alone(&s.stranger, 1), "the lock stays");
    assert!(s.authorize(&[&s.phone, &new_laptop], payment()));
}

#[test]
fn one_device_reaches_only_queue_through_execute() {
    let s = Setup::new();
    let e = &s.e;
    let execute_for = |rule: u32, keys: &[&SigningKey], target: &Address, function: &str| {
        let order: Vec<Val> = vec![e, s.account.into_val(e), rule.into_val(e)];
        let args = vec![
            e,
            target.into_val(e),
            Symbol::new(e, function).into_val(e),
            order.into_val(e),
        ];
        s.try_call(keys, &s.account, "execute", args)
    };
    let execute = |keys: &[&SigningKey], target: &Address, function: &str| {
        execute_for(RULE, keys, target, function)
    };
    assert!(!execute_for(RULE + 1, &[&s.phone], &s.policy, "queue"));
    assert!(execute(&[&s.phone], &s.policy, "queue"));
    assert!(!execute(&[], &s.policy, "queue"));
    for (target, function) in [
        (&s.policy, "cancel"),
        (&s.policy, "renew"),
        (&s.policy, "save_recipient"),
        (&s.policy, "remove_recipient"),
        (&s.policy, "set_limit"),
        (&s.policy, "uninstall"),
        (&s.token, "transfer"),
        (&s.token, "approve"),
        (&s.stranger, "queue"),
    ] {
        assert!(!execute(&[&s.phone], target, function), "{function}");
        assert!(execute(&[&s.phone, &s.laptop], target, function));
    }
}

#[test]
fn shared_exchange_address_with_another_number_is_new() {
    let s = Setup::new();
    let exchange = Address::from_str(
        &s.e,
        "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
    );
    let mine = MuxedAddress::new(&exchange, 7);
    let thief = MuxedAddress::new(&exchange, 8);
    s.client().save_recipient(&s.account, &RULE, &mine);
    let pay = |to: Val| {
        let args = vec![&s.e, s.account.into_val(&s.e), to, 5000i128.into_val(&s.e)];
        s.try_call(&[&s.phone], &s.token, "transfer", args)
    };
    assert!(pay(mine.to_val()));
    assert!(!pay(thief.to_val()));
    assert!(!pay(exchange.to_val()));
}

#[test]
fn settings_can_be_changed_and_undone() {
    let s = Setup::new();
    let client = s.client();
    client.set_limit(&s.account, &RULE, &10);
    assert!(!s.pay_alone(&s.stranger, 11));
    assert!(client.try_set_limit(&s.account, &RULE, &-1).is_err());

    client.save_recipient(&s.account, &RULE, &s.stranger);
    client.save_recipient(&s.account, &RULE, &s.stranger);
    assert_eq!(client.settings(&s.account, &RULE).recipients.len(), 2);
    assert!(s.pay_alone(&s.stranger, 5000));
    client.remove_recipient(&s.account, &RULE, &s.stranger);
    assert!(!s.pay_alone(&s.stranger, 5000));
    assert!(client
        .try_remove_recipient(&s.account, &RULE, &s.stranger)
        .is_err());

    s.queue(&s.stranger, 5000);
    client.cancel(&s.account, &RULE, &s.stranger, &5000);
    s.advance(DAY);
    assert!(!s.pay_alone(&s.stranger, 5000));
    assert!(client
        .try_cancel(&s.account, &RULE, &s.stranger, &5000)
        .is_err());
}

#[test]
fn a_removed_recipient_is_gone_even_if_listed_twice() {
    let mut s = Setup::new();
    let mut settings = s.default_settings();
    let saved = settings.recipients.get(0).unwrap();
    settings.recipients.push_back(saved);
    let signers = vec![&s.e, s.signer(&s.phone), s.signer(&s.laptop)];
    s.account = s.deploy(signers, settings);
    assert!(s.pay_alone(&s.saved, 5000));
    s.client().remove_recipient(&s.account, &RULE, &s.saved);
    assert!(!s.pay_alone(&s.saved, 5000));
}

#[test]
fn accounts_do_not_share_limits_or_queues() {
    let mut s = Setup::new();
    let first = s.account.clone();
    let signers = vec![&s.e, s.signer(&s.phone), s.signer(&s.laptop)];
    let second = s.deploy(signers, s.default_settings());
    s.queue(&s.stranger, 4000);
    assert!(s.pay_alone(&s.stranger, LIMIT));
    s.advance(DAY - 1);
    s.account = second;
    assert!(s.pay_alone(&s.stranger, LIMIT));
    s.advance(1);
    assert!(!s.pay_alone(&s.stranger, 4000));
    s.account = first;
    assert!(s.pay_alone(&s.stranger, 4000));
}

#[test]
fn unsafe_installations_are_refused() {
    let s = Setup::new();
    let install = |signers: Vec<Signer>, settings: Settings| {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            s.deploy(signers, settings);
        }))
        .is_ok()
    };
    let two = vec![&s.e, s.signer(&s.phone), s.signer(&s.laptop)];
    let good = s.default_settings();
    assert!(install(two.clone(), good.clone()));
    assert!(!install(vec![&s.e, s.signer(&s.phone)], good.clone()));

    let package = good.packages.get(0).unwrap();
    let change = |edit: &dyn Fn(&mut Settings)| {
        let mut settings = good.clone();
        edit(&mut settings);
        settings
    };
    let unsafe_settings = [
        change(&|c| c.packages = vec![&s.e]),
        change(&|c| c.packages = Vec::from_iter(&s.e, (0..9).map(|_| package.clone()))),
        change(&|c| c.daily_limit = -1),
        change(&|c| c.queue_delay = 0),
        change(&|c| c.queue_delay = MAX_QUEUE_DELAY + 1),
        // A mistyped owner would leave the account silently unprotected.
        change(&|c| {
            c.packages.push_back(WatchedPackage {
                name: package.name.clone(),
                owner: s.stranger.clone(),
            })
        }),
    ];
    for settings in unsafe_settings {
        assert!(!install(two.clone(), settings));
    }
}
