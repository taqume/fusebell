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
| Accounts do not extend the contract code's lifetime | The first payment paid 8.7 XLM of rent on testnet. The deployer now pays it once, and the watcher should extend it with `ExtendFootprintTTL` |
| A baseline is extended by its owner only | It can reach 25 KB. Registering 1,557 versions cost 2.1 XLM, which a hunter should not pay again |
| `approve` is refused for a version in the baseline | An approval of another file would make an old release reportable |
| A challenge window lasts 7 days at most, a payment queue 30 | An endless window would keep a hunter's deposit forever |
| An account created during an incident starts locked | The count alone would treat the open incident as already seen |
| Approving another file and then the first one again restarts the clock | The first approval was withdrawn in between, so its age means nothing |
| A seal contains the record's owner | A hijacker could register the same package for an account of their own, open a hunter's seal there and leave the real report without one |
| An npm key added by a team counts after seven days | An owner could otherwise add a key of their own, report to themselves and take an advertised bounty back without the notice |
| One device may call `queue` only for its own rule | The policy would otherwise let a device of one rule touch the queue of another |

## Known limits

- npm's attestation key is fixed in the registry. If npm replaces it, nobody can refute a claim about a release logged with the new key. The watcher has to report `degraded` and new dependency rules have to stop.
- The daily limit is a fixed 24-hour window that starts with the first payment. Two limits can be spent around its end.
- A hunter can refute their own false claim and get the deposit back. That buys a short caution for a network fee, once per release. Saved recipients are unaffected.
- After npm changes its signing key, a record cannot take reports signed with the new one for seven days. The watcher says so and keeps the evidence.
- Anyone who sees a refutation on its way can copy it and name themselves as the receiver of the deposit. A false claimant could do so to save their own deposit. The claim is cancelled either way.
