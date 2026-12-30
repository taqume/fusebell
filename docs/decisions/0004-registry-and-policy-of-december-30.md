# 0004: New rules for the registry and the account policy

Date: 2026-12-30

Seven reviews of the contracts, each with tests, led to a new registry and a new policy. The vault and both verifiers stay the same contracts.

## Registry

| Decision | Reason |
|---|---|
| A build's certificate may be 90 days old at the time of the claim, and not younger than the claim | The certificate and its key work for ever here. Whoever once ran code in a repository's pipeline could refute true claims years later. The registries for the replay and for `npm run judge` take 10 years, because they use real releases from the past |
| `record_build` notes a healthy release before anyone accuses it | npm deletes a release's build record together with the release. Afterwards nobody could refute a claim about it |
| A closed release is either a `Violation` or `Sound` | Both used to read `Closed`, so `fusebell gate` could not refuse a release that was proven to be unauthorised |
| `retire` ends a dependency rule at once, for good, and only for new claims | If Sigstore or npm change a format, healthy releases can be accused and nobody can refute. Open claims end as usual, so an owner cannot take a hunter's claim away |
| An owner can add up to five certificate logs, each after seven days | Sigstore's log key is fixed in the contract. A proof names the log by number, 0 is the one built in |
| `withdraw` works from the 7th to the 14th day after `leave` | A notice never ran out. A team could keep an old one and pull an advertised bounty the moment it saw a hijack |
| An approval that counts cannot be replaced, only revoked | A rebuild approved by mistake made the published file reportable |
| `report` and `refute` never pay the registry itself | That money would belong to nobody |
| Versions may have 256 characters, and entries are stored under their SHA-256 | npm allows as many. A thief could otherwise pick a name that nobody can report |

**What follows from the 90 days.** A healthy release has to be recorded within 90 days, or be older than the rule. The watcher records each one in the minute it sees it. A release that nobody recorded for 90 days could be accused, and nobody could refute it.

**What follows from added logs.** Whoever holds the key of an added log can refute any claim about that record. So can an owner who adds a key of their own, and half of the hunter's deposit goes to whoever refutes. The key counts after seven days, and `record` lists it. A hunter who does not know the owner should not claim where a log was added.

## Policy

| Decision | Reason |
|---|---|
| `renew` names the number of incidents it ends | A site could have "unlock" signed on a quiet day and use it after the next incident |
| An account created during an incident needs a renewal too | A stolen key could queue a payment during the incident, and it went out when the incident ended |
| The daily limit counts the last 24 hours in hourly parts | Two limits could be spent within a second. A payment of 0 is not counted |
| One device can cancel a queued payment | The owner of two devices has one left when the other is stolen. A thief can cancel as well, which delays a payment and moves no money |
| A queued payment can go out for three days | It used to wait for ever. Announcing it again keeps the first time, otherwise a stolen device could hold it back |
| Nothing is queued while the account is locked or a claim is open | The wait would run while the owner is busy with the incident |
| A payment made with both devices leaves the queue | It could go out a second time |
| A rule with the policy keeps two signers | With one left, nobody can unlock the account. The account checks every call of a transaction before it makes the first, so the policy counts the removals of a ledger. Two transactions in one ledger share that count, and the second may have to be sent again |
| `remove_policy`, `remove_context_rule` and a new expiry need every signer | Without the policy, the account asks for all signers. If one is lost, nothing would work any more |
| Only the account itself calls `uninstall`, when a rule drops the policy. Asked for directly or through `execute`, it is refused, also with every signer | It deleted the settings while the rule kept the policy. From then on every call failed, `remove_policy` too, and the money was locked for good |
| `set_packages` follows other packages or another registry | Removing and adding the policy was the only way. It lost the saved recipients, and with a lost device the account. It is refused while the account is locked or a package has an open incident |
| Saved recipients are stored as addresses | Only their digests were stored, so nobody could list whom one device may pay |

**What stays open.** The checks on signers cover the rule that carries the policy. Another rule without it can still change the account, which is why `closeOpenRules` closes such rules first. Payments that a stolen key signed in advance work again after a renewal: whoever lost a device has to replace it before they unlock.

**Tests.** [build_records.rs](../../contracts/registry/src/tests/build_records.rs) and [withdrawn_rules.rs](../../contracts/registry/src/tests/withdrawn_rules.rs) for the registry, [tests.rs](../../contracts/policy/src/tests.rs) for the policy. [conservation.rs](../../contracts/registry/src/tests/conservation.rs) mixes the new calls into its random sequences. Each new rule was removed once, and each time a test failed.
