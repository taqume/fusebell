# Design

Fusebell turns npm's own signature on an unauthorised release into a payment to whoever brings it, and into a lock on accounts that subscribed. This page explains how the parts fit and why they look the way they do. Attacks are listed in the [threat model](THREAT_MODEL.md).

## Parts

```mermaid
flowchart TB
  npm[(npm registry)] -- "release, signature, build record" --> W[Watcher]
  W -- "seal, then report or accuse" --> R[Registry contract]
  T[Team account, 2 of 3] -- "claim, watch, approve, clear" --> R
  V[Vault] -- "may I pay this?" --> P[Policy contract]
  P -- "state(package, owner)" --> R
  D1[First device: Varial] --> V
  D2[Second device: passkey] --> A[Approval page] --> V
```

| Part | Where | Job |
|---|---|---|
| Registry | [contracts/registry](../contracts/registry) | Rules, bounties, evidence, incidents |
| Policy | [contracts/policy](../contracts/policy) | Decides how many devices a payment needs |
| Vault | [contracts/vault](../contracts/vault) | A plain OpenZeppelin smart account |
| Verifiers | [contracts/verifier-passkey](../contracts/verifier-passkey), [verifier-ed25519](../contracts/verifier-ed25519) | Check the second device. Ed25519 is for automatic runs |
| Core, CLI, watcher | [packages](../packages) | npm, Sigstore and Stellar helpers, commands, bot |
| Site, approval page | [apps](../apps) | The live demo and the page that holds the passkey |

No contract has an admin or an upgrade path. The npm key, the Rekor key and the waiting times are fixed when the registry is created. The key of Sigstore's certificate log is a constant in its code. A team can add another log for its own record, which counts after seven days.

## Two rules

**Own package.** The team publishes one empty version named `0.0.0-guard.<its Stellar address>`. npm signs it, and that signature ties the package to the address. From then on every release needs an on-chain approval of its exact file, 900 seconds before it counts. A signed release without one is an incident at once.

**Dependency.** The author does not take part. The team names the GitHub repository that builds the package, by the number GitHub gave it. Any release can be accused against a deposit. Anyone can show that this repository built it. They get half of the deposit and the other half joins the bounty, so a false claim always [costs something](decisions/0003-split-deposit.md). If nobody does within 30 minutes, it becomes an incident. A valid record of another repository does not count, [and this is why](decisions/0002-build-repository.md). Sigstore's authority signs with P-384, which Stellar cannot verify natively. Its log countersigns every certificate with P-256, so the contract checks the log's stamp. A build may be 90 days old when it is accused, and a healthy one can be recorded before anyone doubts it.

```mermaid
sequenceDiagram
  participant H as Hunter
  participant R as Registry
  participant A as Subscribed account
  H->>R: seal(hash)
  Note over H,R: at least one ledger later
  H->>R: accuse(release, npm's signature, salt), pays the deposit
  R-->>A: state: claim pending
  Note over A: new recipients need two devices
  alt someone shows that the package's repository built it
    H--xR: refute(build record): half of the deposit to the bringer, half to the bounty
  else the window passes
    H->>R: settle(): bounty and deposit
    R-->>A: state: incident open
  end
```

Anyone may call `settle`. If the hunter's account cannot take the money at that moment, the claim closes all the same and `collect` sends the money later, only ever to the hunter.

The second rule is offered only where at least 90% of the last 50 stable releases, and at least ten, have a record. [How often it would have been wrong](EVIDENCE.md#false-alarms).

## What an account does

| State of the watched packages | Saved recipient | New recipient | Change of settings |
|---|---|---|---|
| Quiet | one device | one device up to a daily limit, more after 24 hours in a queue | two devices |
| Claim pending | one device | two devices | two devices |
| Incident | one device | two devices, older queued payments are void | two devices |

One device may do three things only: transfer the account's token, announce a payment, and cancel one. The limit counts the last 24 hours in hourly parts. An announced payment can go out for three days after its wait. Two devices may do everything but leave the rule with fewer than two signers. Ending the protection takes every signer. The lock stays until the team closes the incident and the user renews with two devices.

The policy calls `state(package, owner)` during the payment itself. No message has to reach the account. With `set_packages`, two devices let the account follow other packages or another registry, and it keeps its recipients.

## Bytes

| What | Layout |
|---|---|
| npm's signature | P-256 over `SHA-256(name "@" version ":" integrity)`, sent as `r ‖ s` with a low `s` |
| Record ID | `SHA-256(name ‖ 0x00 ‖ XDR(owner))` |
| Seal | `SHA-256(name ‖ version ‖ signature ‖ XDR(owner) ‖ XDR(hunter) ‖ salt)` |
| Baseline | first 16 bytes of each old version's SHA-256, sorted, found by binary search |
| Recipient ID | `SHA-256(XDR(address))`. The number of a muxed address is part of it |
| Build record | The build's certificate without its stamp, the stamp of Sigstore's certificate log (P-256, RFC 6962), the statement npm shows and the build's signature over it. The contract reads the repository's number and the build's key from the certificate |
| Time of a publication | Sigstore's Rekor v1 signed entry timestamp, for approvals that came too late. The contract rebuilds the signed text and reads no JSON |
| Second device | `SHA-256(XDR({account, context_rule_ids, signature_payload}))`, used as the WebAuthn challenge |

The record ID contains the owner, so nobody can occupy a package's name. The seal contains the hunter, so a copied report earns nothing, and the owner, so nobody can use it up in a record of their own.

## Rent

A write, and a read that a payment makes, extends an entry to 60 days once fewer than 30 are left. Two large items are extended by those who should pay for them: baselines by their owner, contract code by `npm run extend`.

Decisions that are easy to get wrong are collected with their reasons in [decisions/0001](decisions/0001-contract-rules.md), [0002](decisions/0002-build-repository.md) and [0004](decisions/0004-registry-and-policy-of-december-30.md).

## Related work

Fusebell uses no code from these projects.

- [Instant Karma PKI](https://www.ieee-security.org/TC/SP2017/papers/290.pdf) and [HoneyPause](https://github.com/merklejerk/honeypause) also pay for proofs.
- [3pm](https://github.com/Unchanted/3pm) records approvals of npm releases on chain.
- [TAINT](https://github.com/juli/taint) designs payouts for proven tampering.

Fusebell checks npm's own signature in the contract, pays for the proof, and lets users' accounts react during the payment itself.
