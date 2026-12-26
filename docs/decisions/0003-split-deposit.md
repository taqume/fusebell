# 0003: A false claim always costs something

Date: 2026-12-27

**Before.** Whoever brought the build record against a false claim got the whole deposit. A claimant could bring that record too, right after the claim. The claim asks every account that follows the package for a second device, so for a network fee anyone could cause a short caution, once per release.

**Now.** `refute` pays half of the deposit to whoever brings the record. The other half joins the package's bounty. An odd amount leaves its last unit in the bounty.

| Decision | Reason |
|---|---|
| Half, not all of it, into the bounty | A stranger still has a reason to bring the record. The team's own watcher does it anyway |
| The bounty, not the network or a treasury | The money pays for the next real incident of the package that was wrongly accused. Nobody has to administer it |
| A withdrawal notice stays as it is | `fund` cancels one. If a refuted claim did so too, a stranger could keep a team from its bounty again and again, at half a deposit each time |
| No other rule changes | An honest hunter still gets the bounty and the whole deposit from `settle`. Accounts still read `state` |

**What it does not end.** Someone may still pay half a deposit for a caution of a few minutes. It ends as soon as the record is on the ledger, each release can be accused once, and saved recipients are paid all the while.

**Tests.** [treasury.rs](../../contracts/registry/src/tests/treasury.rs) covers the claimant's own refutation, odd amounts, a pending withdrawal, an empty bounty and a receiver who cannot be paid. [conservation.rs](../../contracts/registry/src/tests/conservation.rs) checks after each of thousands of random calls that the registry holds what it owes.

Contracts here cannot be changed, so this is a new registry. The account policy, the vault and the verifiers stay the same contracts, and accounts that follow the old registry keep working with it.
