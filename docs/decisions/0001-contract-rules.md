# 0001: Contract rules that are easy to get wrong

Date: 2026-12-24

| Decision | Reason |
|---|---|
| `approve` is refused for dependency rules | The owner could otherwise approve a hijacked release and silence a true claim |
| Approving the same file again keeps the first time | A repeated approval would restart the 15-minute clock and turn a good release into an incident |
| `fund` cancels a withdrawal notice | A team could otherwise keep an expired notice and pull an advertised bounty at any moment |
| `state` fails for an unknown record | A mistyped owner would leave an account silently unprotected. The policy reads `state` when it is installed |
| Queued payments must be newer than the last renewal | Covers payments queued before an incident, during it, and before a reinstallation |
| `claim` takes no key index | Extra npm keys belong to a record, and none exists yet when it is claimed |
| Accounts do not extend the contract code's lifetime | The first payment paid 8.7 XLM of rent on testnet. `npm run deploy` now pays 170 days in advance, and `npm run extend` repeats it |
| A baseline is extended by its owner only | It can reach 25 KB. Registering 1,557 versions cost 2.1 XLM, which a hunter should not pay again |
| `approve` is refused for a version in the baseline | An approval of another file would make an old release reportable |
| A challenge window lasts 7 days at most, a payment queue 30 | An endless window would keep a hunter's deposit forever |
| An account created during an incident starts locked, and its owner has to renew | The count alone would treat the open incident as already seen. Until 30 December 2026 the end of the incident was enough, but a payment queued by a stolen key could then go out at that moment |
| Approving another file and then the first one again restarts the clock | The first approval was withdrawn in between, so its age means nothing |
| A seal contains the record's owner | A hijacker could register the same package for an account of their own, open a hunter's seal there and leave the real report without one |
| An npm key added by a team counts after seven days | An owner could otherwise add a key of their own, report to themselves and take an advertised bounty back without the notice |
| One device may call `queue` only for its own rule | The policy would otherwise let a device of one rule touch the queue of another |
| `settle` keeps what a hunter cannot receive, and `collect` sends it later | An account whose offers to buy XLM leave no room would otherwise keep its claim open for good, block `withdraw` and `clear`, and lock subscribed accounts |
| That money goes to the hunter, never into the team's bounty | Whoever calls `settle` can make the payment fail, for example from below 95 nested contracts. A team could otherwise take back the bounty and the hunter's deposit |

## A payment that fails

Checked on testnet with a registry of its own, on 24 December 2026.

| Try | Result |
|---|---|
| `settle` for a hunter who cannot receive XLM | [Settled](https://stellar.expert/explorer/testnet/tx/97ccdc10229bb14e83836e094125259cf2fa04098afb7842136f438438d9d0f1), bounty and deposit set aside. [`collect`](https://stellar.expert/explorer/testnet/tx/e9d1a845d93f01e4026ca4161bf83f60e444b5316400c78cf259c18a0859037b) paid them in full once there was room |
| `settle` for an honest hunter with [30%](https://stellar.expert/explorer/testnet/tx/e2ea3c92ef57784daffc7b335fcc3c014d4244940ecd6ae9bde715d62ec71024), [80%](https://stellar.expert/explorer/testnet/tx/abb92cb9f133b793fddf8d9d7f113efe38dae890c67f930b6061fe1d1f5da994) and [90%](https://stellar.expert/explorer/testnet/tx/882b94a99743d8ad01ff128e923286c0872eb0b662c97160a1ce715393f9a2ad) of the instructions, or [one byte](https://stellar.expert/explorer/testnet/tx/d6ad67a76aa23a8e93883c49318c3945dba85d5ab8ec71fda0a0aabbfd362416) too few to write | The network undid the whole call. The claim stayed open |
| The same with the hunter's account [missing from the footprint](https://stellar.expert/explorer/testnet/tx/7f7b80c02e096d1b9920219791aeb19a4fe0af4f6e93bd7d7af8a2676bb48b25), or [read-only](https://stellar.expert/explorer/testnet/tx/73d0fefa6b07a6b81ecba3e8f757766970bdfff01c23f4426340faf1981d8eff) | Undone as well. A normal `settle` afterwards paid in full |

The simulation reports the registry's own balance as deleted when a payment fails, so it asks for too few bytes and [the network refuses](https://stellar.expert/explorer/testnet/tx/9ddb366f45ed2500162bb5c648c671869d657935953ee21a0ce93d3bdb2d033e). `sendCall` in `packages/core` adds the missing bytes. Other clients have to do the same.

`report`, `refute` and `withdraw` still fail as a whole when their payment fails. Only the caller is paid there, so nobody else waits for it.

## Known limits

- Sigstore's keys are fixed in the registry, see [0002](0002-build-repository.md#0002-a-dependency-has-to-come-from-its-own-repository). If they change, nobody can refute a claim about a newer release until the owner has added the new log. Until then `retire` ends the rule. See [0004](0004-registry-and-policy-of-december-30.md).
- What was spent counts by the hour, so a daily limit is back after 24 to 25 hours. See [0004](0004-registry-and-policy-of-december-30.md).
- A hunter can refute their own false claim and get half of the deposit back. That buys a short caution, once per release, for the other half. Saved recipients are unaffected. See [0003](0003-split-deposit.md).
- After npm changes its signing key, a record cannot take reports signed with the new one for seven days. The watcher says so and keeps the evidence.
- Anyone who sees a refutation on its way can copy it and name themselves as the receiver. They earn half of the deposit at most. The claim is cancelled either way.
