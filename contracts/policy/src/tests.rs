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
        Self::new_in(Env::default())
    }

    fn new_in(e: Env) -> Self {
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
            recipients: vec![e, Recipient::from(&self.saved.clone().into())],
            daily_limit: LIMIT,
            queue_delay: DAY,
        }
    }

    fn both(&self) -> Vec<Signer> {
        vec![&self.e, self.signer(&self.phone), self.signer(&self.laptop)]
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

    fn try_queue(&self, to: &Address, amount: i128) -> bool {
        let client = self.client();
        matches!(
            client.try_queue(&self.account, &RULE, to, &amount),
            Ok(Ok(()))
        )
    }

    fn queue(&self, to: &Address, amount: i128) {
        self.client().queue(&self.account, &RULE, to, &amount);
    }

    /// What the owner's page does: it reads the number of incidents and signs exactly that.
    fn renew(&self) {
        let now = |name| self.state(name).0;
        let incidents = now("axios") + now("wallet-sdk");
        self.client().renew(&self.account, &RULE, &incidents);
    }

    fn state(&self, package: &str) -> (u32, bool, bool) {
        let name = Bytes::from_slice(&self.e, package.as_bytes());
        TestRegistryClient::new(&self.e, &self.registry).state(&name, &self.owner)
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
    s.advance(HOUR);
    assert!(
        s.pay_alone(&s.stranger, 100),
        "the limit is back within 25 hours"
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
    // Knowing about an incident is not the same as having replaced a stolen key.
    s.set_state("wallet-sdk", (1, false, false));
    assert!(!s.pay_alone(&s.stranger, 1));
    s.renew();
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
    assert!(s.client().try_renew(&s.account, &RULE, &1).is_err());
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
    assert!(
        !s.try_queue(&s.token, 4000),
        "nothing is queued while locked"
    );
    s.renew();
    assert!(!s.pay_alone(&s.stranger, 4000));
    s.advance(1);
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

/// The account applies the rule that the signer names. `closeOpenRules` in packages/core therefore
/// closes the others before an account subscribes.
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
fn one_device_reaches_only_its_queue_through_execute() {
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
    // The owner of two devices has only one left when the other is stolen.
    assert!(execute(&[&s.laptop], &s.policy, "cancel"));
    assert!(!execute_for(RULE + 1, &[&s.phone], &s.policy, "cancel"));
    for (target, function) in [
        (&s.policy, "set_packages"),
        (&s.policy, "renew"),
        (&s.policy, "save_recipient"),
        (&s.policy, "remove_recipient"),
        (&s.policy, "set_limit"),
        (&s.policy, "uninstall"),
        (&s.token, "transfer"),
        (&s.token, "approve"),
        (&s.stranger, "queue"),
        (&s.stranger, "cancel"),
    ] {
        assert!(!execute(&[&s.phone], target, function), "{function}");
        // Deleting the settings behind the account would lock it for good.
        let allowed = function != "uninstall";
        assert_eq!(execute(&[&s.phone, &s.laptop], target, function), allowed);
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

#[test]
fn nobody_else_changes_an_account() {
    let s = Setup::new();
    let policy = s.client();
    let to = MuxedAddress::from(s.stranger.clone());
    let rule = TestAccountClient::new(&s.e, &s.account).get_context_rule(&RULE);
    let both = rule.signers.clone();
    let settings = s.default_settings();
    let other = Address::generate(&s.e);
    s.queue(&s.stranger, 4000);

    s.e.set_auths(&[]);
    let (account, packages) = (&s.account, &settings.packages);
    assert!(policy.try_set_limit(account, &RULE, &1_000_000).is_err());
    assert!(policy.try_save_recipient(account, &RULE, &to).is_err());
    assert!(policy
        .try_remove_recipient(account, &RULE, &s.saved)
        .is_err());
    assert!(policy.try_queue(account, &RULE, &to, &5).is_err());
    assert!(policy.try_cancel(account, &RULE, &to, &4000).is_err());
    assert!(policy.try_renew(account, &RULE, &0).is_err());
    let moved = policy.try_set_packages(account, &RULE, &s.registry, packages);
    assert!(moved.is_err());
    assert!(policy.try_uninstall(&rule, account).is_err());
    assert!(policy.try_install(&settings, &rule, &other).is_err());
    let payment = s.transfer(&s.stranger, 1);
    assert!(policy.try_enforce(&payment, &both, &rule, account).is_err());
    // The same calls with the account's word, so it was that word that was missing.
    s.e.mock_all_auths();
    policy.enforce(&payment, &both, &rule, account);
    policy.install(&settings, &rule, &other);
    policy.uninstall(&rule, account);
}

/// A site can have "unlock" signed on a quiet day and keep it for the next incident.
#[test]
fn a_renewal_names_the_incidents_it_ends() {
    let s = Setup::new();
    let renew = |incidents: u32| {
        let result = s.client().try_renew(&s.account, &RULE, &incidents);
        matches!(result, Ok(Ok(())))
    };
    assert!(renew(0), "voids waiting payments on a quiet day");
    s.set_state("axios", (1, false, false));
    assert!(!renew(0), "signed before the incident");
    assert!(!s.pay_alone(&s.stranger, 1));
    assert!(!renew(2));
    assert!(renew(1));
    assert!(s.pay_alone(&s.stranger, 1));
}

#[test]
fn a_claim_open_at_installation_locks_if_it_is_confirmed() {
    let mut s = Setup::new();
    s.set_state("axios", (0, false, true));
    s.account = s.deploy(s.both(), s.default_settings());
    s.set_state("axios", (0, false, false));
    assert!(s.pay_alone(&s.stranger, 1));
    s.set_state("axios", (1, false, false));
    assert!(!s.pay_alone(&s.stranger, 1));
}

#[test]
fn no_24_hours_ever_see_more_than_the_limit() {
    // Seconds into the first hour, so that every position inside an hour is met.
    for offset in [1, HOUR - 1] {
        let s = Setup::new();
        s.e.ledger().set_timestamp(1_000 * HOUR + offset);
        let mut paid: std::vec::Vec<(u64, i128)> = std::vec![];
        for step in 0..120u64 {
            let now = s.e.ledger().timestamp();
            // As much as possible, in uneven steps.
            for amount in [LIMIT, 37, 11, 1] {
                while s.pay_alone(&s.stranger, amount) {
                    paid.push((now, amount));
                }
            }
            s.advance(HOUR / 3 + step % 7 * 100);
        }
        for (end, _) in &paid {
            let day = paid.iter().filter(|(at, _)| at <= end && at + DAY > *end);
            assert!(day.map(|(_, amount)| amount).sum::<i128>() <= LIMIT);
        }
        let total: i128 = paid.iter().map(|(_, amount)| amount).sum();
        assert!(total >= 2 * LIMIT, "it does come back: {total}");
    }
}

#[test]
fn a_payment_of_nothing_starts_no_day() {
    let s = Setup::new();
    assert!(s.pay_alone(&s.stranger, 0));
    s.e.as_contract(&s.policy, || {
        let spent = storage::spending(&s.e, &(s.account.clone(), RULE));
        assert!(spent.is_empty());
    });
    s.set_state("axios", (1, true, false));
    assert!(!s.pay_alone(&s.stranger, 0), "not even that while locked");
}

#[test]
fn a_waiting_payment_has_three_days() {
    for (after, goes_out) in [
        (DAY - 1, false),
        (DAY, true),
        (4 * DAY - 1, true),
        (4 * DAY, false),
        (400 * DAY, false),
    ] {
        let s = Setup::new();
        s.queue(&s.stranger, 4000);
        s.advance(after);
        assert_eq!(s.pay_alone(&s.stranger, 4000), goes_out, "{after}");
        if after >= 4 * DAY {
            s.queue(&s.stranger, 4000);
            assert!(!s.pay_alone(&s.stranger, 4000));
            s.advance(DAY);
            assert!(s.pay_alone(&s.stranger, 4000), "announced anew");
        }
    }
}

/// Whoever stole one device could otherwise hold back the owner's payment for ever.
#[test]
fn announcing_again_keeps_the_clock() {
    let s = Setup::new();
    s.queue(&s.stranger, 4000);
    s.advance(DAY - 1);
    s.queue(&s.stranger, 4000);
    s.advance(1);
    assert!(s.pay_alone(&s.stranger, 4000));
}

#[test]
fn nothing_is_queued_during_an_incident_or_a_claim() {
    let s = Setup::new();
    for state in [(1, true, false), (0, false, true), (1, false, false)] {
        s.set_state("axios", state);
        assert!(!s.try_queue(&s.stranger, 4000), "{state:?}");
    }
    s.renew();
    assert!(s.try_queue(&s.stranger, 4000));
}

#[test]
fn a_payment_made_with_both_devices_leaves_the_queue() {
    let s = Setup::new();
    s.queue(&s.stranger, 4000);
    s.advance(DAY);
    assert!(s.pay_together(&s.stranger, 4000));
    assert!(!s.pay_alone(&s.stranger, 4000), "it is not paid twice");

    // Nor is one that needed no queue in the end.
    s.queue(&s.stranger, 4000);
    s.advance(DAY);
    s.client().save_recipient(&s.account, &RULE, &s.stranger);
    assert!(s.pay_alone(&s.stranger, 4000));
    s.client().remove_recipient(&s.account, &RULE, &s.stranger);
    assert!(!s.pay_alone(&s.stranger, 4000));
}

#[test]
fn a_rule_keeps_two_signers() {
    let mut s = Setup::new();
    let backup = SigningKey::from_bytes(&[4; 32]);
    let spare = SigningKey::from_bytes(&[5; 32]);
    let e = s.e.clone();
    let remove = |s: &Setup, keys: &[&SigningKey], which: &[u32]| {
        let account = TestAccountClient::new(&s.e, &s.account);
        let ids = account.get_context_rule(&RULE).signer_ids;
        let calls = which.iter().map(|i| {
            let id = ids.get(*i).unwrap();
            let args = vec![&s.e, RULE.into_val(&s.e), id.into_val(&s.e)];
            s.call(&s.account, "remove_signer", args)
        });
        s.authorize(keys, Vec::from_iter(&s.e, calls))
    };
    assert!(
        !remove(&s, &[&s.phone, &s.laptop], &[1]),
        "two would be one"
    );

    let three = [&s.phone, &s.laptop, &backup].map(|key| s.signer(key));
    s.account = s.deploy(Vec::from_array(&e, three), s.default_settings());
    assert!(remove(&s, &[&s.phone, &backup], &[1]));
    next_ledger(&s);
    // The account asks about every call of a transaction before it makes the first one.
    assert!(!remove(&s, &[&s.phone, &backup], &[0, 1]));

    let four = [&s.phone, &s.laptop, &backup, &spare].map(|key| s.signer(key));
    s.account = s.deploy(Vec::from_array(&e, four), s.default_settings());
    assert!(!remove(&s, &[&s.phone, &backup], &[1, 2, 3]));
    assert!(remove(&s, &[&s.phone, &backup], &[1, 3]));
}

fn next_ledger(s: &Setup) {
    s.e.ledger().with_mut(|l| l.sequence_number += 1);
}

/// Without the policy, OpenZeppelin asks for every signer. A lost one would freeze the account.
#[test]
fn ending_the_protection_takes_every_signer() {
    let mut s = Setup::new();
    let backup = SigningKey::from_bytes(&[4; 32]);
    let signers = [&s.phone, &s.laptop, &backup].map(|key| s.signer(key));
    s.account = s.deploy(Vec::from_array(&s.e, signers), s.default_settings());
    let e = &s.e;
    let two = [&s.phone, &backup];
    let all = [&s.phone, &s.laptop, &backup];
    let policy_id = TestAccountClient::new(e, &s.account).get_policy_id(&s.policy);
    let expiry: Val = Some(1_000_000u32).into_val(e);
    for (function, second) in [
        ("remove_policy", Some(policy_id.into_val(e))),
        ("remove_context_rule", None),
        ("update_context_rule_valid_until", Some(expiry)),
    ] {
        let call = |rule: u32, keys: &[&SigningKey]| {
            let mut args: Vec<Val> = vec![e, rule.into_val(e)];
            args.extend(second.iter().cloned());
            s.try_call(keys, &s.account, function, args)
        };
        assert!(!call(RULE, &two), "{function}");
        assert!(call(RULE, &all), "{function}");
        assert!(call(RULE + 1, &two), "another rule: {function}");
    }
}

#[test]
fn an_account_moves_to_other_packages_without_starting_over() {
    let s = Setup::new();
    let e = &s.e;
    let new_registry = e.register(TestRegistry, ());
    let new_owner = Address::generate(e);
    let name = Bytes::from_slice(e, b"wallet-sdk");
    let set = |state: (u32, bool, bool)| {
        TestRegistryClient::new(e, &new_registry).set(&name, &new_owner, &state);
    };
    set((3, false, false));
    let package = WatchedPackage {
        name: name.clone(),
        owner: new_owner.clone(),
    };
    let move_to = |packages: &Vec<WatchedPackage>| {
        let client = s.client();
        let result = client.try_set_packages(&s.account, &RULE, &new_registry, packages);
        matches!(result, Ok(Ok(())))
    };
    let one = vec![e, package.clone()];

    s.set_state("axios", (1, true, false));
    assert!(!move_to(&one), "an open incident is not left behind");
    s.set_state("axios", (1, false, false));
    assert!(!move_to(&one), "nor is a lock");
    s.renew();
    set((3, true, false));
    assert!(!move_to(&one), "nor does one start in an incident");
    set((3, false, false));
    assert!(!move_to(&vec![e]));
    assert!(!move_to(&Vec::from_iter(
        e,
        (0..9).map(|_| package.clone())
    )));
    let unknown = WatchedPackage {
        name: name.clone(),
        owner: s.stranger.clone(),
    };
    assert!(!move_to(&vec![e, unknown]));

    assert!(s.pay_alone(&s.stranger, 60));
    s.queue(&s.token, 4000);
    assert!(move_to(&one));
    let settings = s.client().settings(&s.account, &RULE);
    assert_eq!(
        (settings.registry, settings.packages),
        (new_registry.clone(), one)
    );
    assert_eq!(settings.recipients.len(), 1, "recipients stay");
    assert!(!s.pay_alone(&s.stranger, 60), "so does what was spent");
    assert!(
        s.pay_alone(&s.stranger, 40),
        "three old incidents lock nothing"
    );
    s.advance(DAY);
    assert!(!s.pay_alone(&s.token, 4000), "waiting payments are void");
    s.set_state("axios", (2, true, false));
    s.advance(HOUR);
    assert!(s.pay_alone(&s.stranger, 1), "the old package is history");
    set((4, false, false));
    assert!(!s.pay_alone(&s.stranger, 1));
}

/// A wallet has to show whom one device may pay without a limit.
#[test]
fn saved_recipients_can_be_read() {
    let s = Setup::new();
    let exchange = Address::from_str(
        &s.e,
        "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
    );
    let customer = MuxedAddress::new(&exchange, 7);
    s.client().save_recipient(&s.account, &RULE, &customer);
    let saved = s.client().settings(&s.account, &RULE).recipients;
    let plain = |address: &Address, id| Recipient {
        address: address.clone(),
        id,
    };
    let expected = vec![&s.e, plain(&s.saved, None), plain(&exchange, Some(7))];
    assert_eq!(saved, expected);
}

/// The network archives an entry after a week unless the contract extends it.
#[test]
fn an_account_outlives_the_network_defaults() {
    const DAY_IN_LEDGERS: u32 = 17_280;
    let e = Env::default();
    e.ledger().with_mut(|l| {
        l.min_persistent_entry_ttl = 7 * DAY_IN_LEDGERS;
        l.max_entry_ttl = 180 * DAY_IN_LEDGERS;
    });
    let s = Setup::new_in(e);
    let rule = (s.account.clone(), RULE);
    let left = |key: &storage::Key| {
        let store = |e: &Env| e.storage().persistent().get_ttl(key);
        s.e.as_contract(&s.policy, || store(&s.e))
    };
    use soroban_sdk::testutils::storage::Persistent as _;
    s.queue(&s.stranger, 4000);
    assert!(s.pay_alone(&s.stranger, 1));
    let to = recipient_id(&s.e, &s.stranger.clone().into());
    let keys = [
        storage::Key::Settings(rule.0.clone(), rule.1),
        storage::Key::Seen(rule.0.clone(), rule.1),
        storage::Key::Spending(rule.0.clone(), rule.1),
        storage::Key::Queued(rule.0.clone(), rule.1, to, 4000),
    ];
    for key in &keys {
        assert_eq!(left(key), 60 * DAY_IN_LEDGERS);
    }
    // Reading extends an entry again once fewer than 30 days are left.
    s.e.as_contract(&s.policy, || {
        s.e.ledger()
            .with_mut(|l| l.sequence_number += 31 * DAY_IN_LEDGERS);
        storage::settings(&s.e, &rule);
        storage::seen(&s.e, &rule);
        storage::spending(&s.e, &rule);
    });
    for key in &keys[..3] {
        assert_eq!(left(key), 60 * DAY_IN_LEDGERS);
    }
}

/// The account itself uninstalls the policy when a rule drops it. Asked for directly, it would
/// delete the settings while the rule keeps the policy, and every later call would fail for ever.
#[test]
fn nobody_deletes_the_settings_behind_the_account() {
    let mut s = Setup::new();
    let backup = SigningKey::from_bytes(&[4; 32]);
    let signers = [&s.phone, &s.laptop, &backup].map(|key| s.signer(key));
    s.account = s.deploy(Vec::from_array(&s.e, signers), s.default_settings());
    let e = &s.e;
    let rule = TestAccountClient::new(e, &s.account).get_context_rule(&RULE);
    let args: Vec<Val> = vec![e, rule.into_val(e), s.account.into_val(e)];
    let name = Symbol::new(e, "uninstall");
    let wrapped = vec![e, s.policy.into_val(e), name.into_val(e), args.into_val(e)];
    let all = [&s.phone, &s.laptop, &backup];
    let direct = s.try_call(&all, &s.policy, "uninstall", args);
    let through = s.try_call(&all, &s.account, "execute", wrapped);
    assert!(!direct && !through, "direct {direct}, execute {through}");

    let policy_id = rule.policy_ids.get(0).unwrap();
    let removal = vec![e, RULE.into_val(e), policy_id.into_val(e)];
    assert!(s.try_call(&all, &s.account, "remove_policy", removal));
    TestAccountClient::new(e, &s.account).remove_policy(&RULE, &policy_id);
    assert!(s.client().try_settings(&s.account, &RULE).is_err());
}
