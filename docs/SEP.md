# Draft: package incident interface

This is a draft in the form of a Stellar Ecosystem Proposal. No number is assigned. It is [open for discussion](https://github.com/orgs/stellar/discussions/2100).

## Summary

A read-only contract interface that tells whether a software package had a proven release incident. Wallets, vaults and lending pools can ask for more care while the software their users run is in doubt.

## Motivation

Accounts and pools can react to prices, but not to the state of the software that signs for their users. Warnings about hijacked releases exist, but they live on websites. A contract cannot read them.

## Interface

```rust
/// (incident count, incident open, claim pending)
fn state(e: Env, name: Bytes, owner: Address) -> Result<(u32, bool, bool), Error>;
```

| Value | Meaning |
|---|---|
| `name` | Package name in UTF-8, exactly as the registry spells it, for example `@scope/name` |
| `owner` | Account whose record to read. Several owners may keep records of the same package |
| incident count | Proven incidents so far. It MUST never decrease |
| incident open | The owner has not closed the latest incident |
| claim pending | At least one claim is neither confirmed nor refuted |

An implementation MUST fail for a record that does not exist. Otherwise a typing mistake would look like a healthy package.

An implementation SHOULD extend the lifetime of the entries it reads, so that a record in use is not archived.

## Use by a contract

1. Store the incident count when the user subscribes.
2. Call `state` during the action to protect, not before it.
3. If the count is higher than the stored one, or an incident is open, ask for stronger approval.
4. If a claim is pending, do the same, and end it by itself when the claim is gone.
5. Raise the stored count only with the stronger approval, and never while an incident is open.

A caller SHOULD keep a safe way out, such as payments to known recipients. A false claim must not freeze anyone's money.

## Trust

The caller trusts the registry contract's rules and the owner it names. The owner decides which rule applies to a package and when an incident is closed, but cannot lower the count. What counts as proof is up to the registry and has to be documented by it.

## Reference implementation

[contracts/registry](../contracts/registry) implements the interface, [contracts/policy](../contracts/policy) uses it.
