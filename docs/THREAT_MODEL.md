# Threat model

Fusebell proves that a release was **not authorised**. It needs no opinion about the code. It limits what a thief with one stolen device can take from accounts that carry its policy.

## What it trusts

| Root | If it fails |
|---|---|
| npm's signing key | Its holder can fake incidents. Accounts would ask for a second device, and bounties would be paid out |
| npm's servers | A release they hide from everyone cannot be reported |
| Sigstore's certificate authority and its log | The holder of either key can fake build records and cancel true claims about dependencies |
| GitHub Actions | It vouches for the repository behind a build. If it names a wrong one, a true claim can be cancelled |
| Sigstore's Rekor v1 key | Its holder can hide or invent a late approval. Used for nothing else |
| The team's 2 of 3 members | Two dishonest members can approve anything |
| The user's two devices | Whoever controls both controls the account |
| Stellar | Orders transactions, runs the contracts |

Nobody else has a say. There is no admin key, no vote and no server between the proof and the account.

## Attacks

| Attack | Defence | Tested by |
|---|---|---|
| Hijacked release of the team's package | npm's signature without a matured approval is an incident | [own_package.rs](../contracts/registry/src/tests/own_package.rs) |
| Approval rushed in after publication | It counts 15 minutes later. An earlier seal or Sigstore's time exposes it | own_package.rs, [tick.test.js](../packages/watcher/test/tick.test.js) |
| Hijacked dependency | A claim needs two devices for new recipients at once, before it is decided | [judge.mjs](../scripts/judge.mjs) rows 2 and 3 |
| Thief publishes a dependency from a repository of their own | npm gives that release a valid record too. The contract accepts only the record of the package's own repository, known by a number that nobody else can get | [build.rs](../contracts/registry/src/tests/build.rs), judge row 13, [a real release](EVIDENCE.md#a-release-from-another-repository) |
| Thief publishes with an unusual record, so that watchers call it unreadable | The watcher reads the repository from the certificate first. Another one is claimed, however its record looks | tick.test.js |
| First member's computer names a wrong repository | The second member's computer asks npm which repository built the newest release, and refuses another number | [team.test.js](../packages/cli/test/team.test.js) |
| False claim | The build record of the package's repository cancels it. Whoever shows it gets half of the deposit, the bounty gets the rest. The same release cannot be accused again | judge row 6 |
| Claimant refutes their own false claim to save the deposit | They lose half of it all the same. A refuted claim does not touch a withdrawal notice either, so it cannot keep a team from its bounty | [treasury.rs](../contracts/registry/src/tests/treasury.rs) |
| The thief reports their own release to earn the bounty | The bounty is a fixed amount that the team chose, and one open incident pays it once. The report itself makes every account that follows the package ask for a second device for new recipients, so the thief sets off the alarm | own_package.rs |
| Copied report | The hunter's address is inside the seal | own_package.rs |
| Seal used up in a stranger's record | The record's owner is inside the seal | own_package.rs |
| Hunter's account refuses the payment to keep a claim open | The claim is settled anyway. The money waits for the hunter | [treasury.rs](../contracts/registry/src/tests/treasury.rs) |
| Altered signature | The network's own P-256 check refuses it | judge row 8, 2,016 altered signatures |
| Team hides an incident | The count never falls. Closing an incident does not unlock an account, its user does | [tests](../contracts/registry/src/tests) |
| Team takes the bounty back when it is needed | Seven days of notice, and never while a claim or an incident is open. See also [limits](#limits) | tests |
| Team is tricked into approving a bad file | Each member's own computer rebuilds the release from its source and shows what changed. One guard can raise panic | [release.js](../packages/cli/src/release.js), judge row 11 |
| A release's packing scripts read a member's key during the review | They are shown first and run only after a yes. Without such scripts, the review runs no code of the release | [release.test.js](../packages/cli/test/release.test.js) |
| Fresh poisoned dependency with a proper record | `fusebell gate` refuses releases younger than 72 hours | [gate.test.js](../packages/cli/test/gate.test.js) |
| The package's own build pipeline is hijacked | A release that two members did not approve on Stellar is an incident, whoever built it | own_package.rs |
| A dependency's own build pipeline is hijacked | The right record cancels a true claim. A registered guard raises panic, and a record that comes later does not lift that lock | [dependency.rs](../contracts/registry/src/tests/dependency.rs), judge row 15, [played on testnet](EVIDENCE.md#a-hijacked-build-pipeline) |
| Registered package with an open incident reaches another project | `fusebell gate` stops on every version of it until its team closes the incident | [registered.test.js](../packages/cli/test/registered.test.js), judge row 14 |
| Unapproved release of a registered package reaches another project | `fusebell gate` finds the team's account on npm and refuses what that account did not approve on Stellar in time | [registered.test.js](../packages/cli/test/registered.test.js) |
| Thief registers someone else's package | Two accounts that claim one package stop the gate. A registration younger than 72 hours speeds nothing up, and the output names the account that approved | registered.test.js |
| The wallet lies about a payment | The second device signs on a page of another domain, which has no runtime dependency, decodes the request itself and refuses what it cannot show | [approve.spec.js](../e2e/approve.spec.js) |
| Passkey used by another site | The verifier contract compares the hash of the page's domain | [verifier tests](../contracts/verifier-passkey/src/tests.rs) |
| Thief announces a large payment and waits the 24 hours | The site lists what waits, and checks each payment on the ledger. The owner cancels one or all with both devices | [A cancelled payment](EVIDENCE.md#a-cancelled-payment) |
| Shared exchange address | The customer number is part of the recipient | [policy tests](../contracts/policy/src/tests.rs) |
| A device is lost or stolen | With a third signer as a backup, any two remove the device and add a new one, also during an incident. One device alone can do neither | policy tests, `a_backup_signer_replaces_a_lost_device` |
| Thief uses an older rule of the account | The policy guards the rule it is attached to. Subscribing finds such rules and closes them with both devices. One stolen key cannot add a new one | [rules.test.js](../packages/core/test/rules.test.js), policy tests, [subscribe.mjs](../examples/subscribe/subscribe.mjs) on testnet |
| One watcher fails | Two run on different hosts with different keys, and any bot may join. Each reads the other's sign of life on Stellar and reports itself as `degraded` once the other has been silent for ten minutes. One timer wakes both, so if it stops, only GitHub's own irregular schedule is left ([setup](DEPLOY.md)). The site shows both | tick.test.js |

## Limits

Where the protection ends, and what holds there.

- **Before the first proof** a thief with one device can take the daily limit. Larger payments wait 24 hours in the queue.
- **Around the end of the limit's window** two daily limits can be spent within minutes. The window lasts 24 hours from the first payment.
- **A cancelled payment can be announced again** by whoever still holds the device. It waits another 24 hours, time to remove that device from the account.
- **The list of waiting payments** takes the recipients' names from events, which testnet's RPC keeps for a week. Without them, it says that it cannot be read. Cancelling everything covers older payments too, but Stellar refuses that while an incident is open.
- **An account with only two signers** cannot replace a lost device, and nobody can do it for its owner. Wallets should set up a third signer as a backup from the start.
- **A saved recipient** can always be paid with one device. Whoever saves a wrong address loses that protection.
- **An authorised bad release** is not an incident. If two members approve malicious code, only the panic button is left.
- **A package that no team registered** has no approvals to compare with. For its releases, the gate checks the age, the source and the file.
- **Version names** can have up to 128 characters in a report. The longest of our 2,016 real ones has 46. For a longer one, a guard raises panic.
- **Packing scripts a member agreed to** run with that member's rights. A computer or container that holds only the signing key keeps other keys out of reach.
- **A dependency's own repository.** Whoever can publish from it gets the right record. Rule B does not see that; the 72-hour gate and the daily limit still hold. A guard has to notice it and raise `panic`. Then every account that follows the package asks for the second device [at once](EVIDENCE.md#a-hijacked-build-pipeline).
- **A dependency that moves to a new repository** needs a new record under another team account. It did not happen in the 823 build records we read.
- **Dependencies** can be watched only if their releases almost always have a publish record. 27 of the 71 packages we measured qualify.
- **A team can pay its own bounty to itself.** It can publish an unapproved release and report it, or add a signing key of its own a week before. A bounty is an offer, not a deposit held for hunters. Only the team's money is at stake, and the incident stays on record. It gains no new power over the accounts that follow it: a guard of the team can already ask them for the second device with `panic`. `fusebell status` shows added keys.
- **The first watcher forgets.** Vercel may restart it at any time, and npm deletes a signature together with its release. The second watcher stores what it saw.
- **npm changes its signing key:** reports signed with a new key count seven days after the team added it. The watcher warns at once and keeps the evidence.
- **Sigstore replaces its certificate log or its authority's key:** claims about new releases could no longer be refuted on this registry. The watcher reports `degraded`, and teams should stop using the dependency rule until a new registry exists.
- **Refutations can be copied on their way**, and a false claimant can bring one themselves. Either gets them half of the deposit at most. The claim is cancelled all the same, and the team's own watcher usually brings the record first.
- **Testnet only.** An audit comes before mainnet. Testnet is reset a few times a year. Then the contracts, the evidence and every record have to be [created again](DEPLOY.md). Copies of our transactions are kept in [transactions.json](transactions.json).

If the system errs, the cost is a second device for new recipients, not lost money.
