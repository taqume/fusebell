# Evidence

Everything here happened on Stellar testnet and can be repeated. Raw data: [evidence.json](evidence.json), signed copies of all transactions in [transactions.json](transactions.json), [dependency-rule.json](measurements/dependency-rule.json) and the [test data](../contracts/registry/testdata).

## Everything in use, and one thing it did

| Contract | Address | What happened there |
|---|---|---|
| Registry | [`CAOF2LD2…`](https://stellar.expert/explorer/testnet/contract/CAOF2LD2JR7S2ERFUMP3AFVHCDTM2WMHIPHNJBJOWCZI7M6RIOSUZGLH) | The @nx/devkit claim was settled and the bot paid, [`4daea219`](https://stellar.expert/explorer/testnet/tx/4daea219be65e92684bc285f93441014d88f0b14157e76b084d4ae2bd441d474) |
| Registry for the site's replay | [`CAQWRXEG…`](https://stellar.expert/explorer/testnet/contract/CAQWRXEG7HH532JRYZGZTWTTLNOSZUEMYMR3PRJJTGXI7SJSVDUJ4RZQ) | The run the site plays when it opens ended with the bounty, [`d3236960`](https://stellar.expert/explorer/testnet/tx/d32369602188acd533fedfa2fd12ca98ee6f15541ab2f7e9c9066cbddd347dc6) |
| Account policy | [`CCXZMRZN…`](https://stellar.expert/explorer/testnet/contract/CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX) | It refused the thief's transfer, [`eddb4492`](https://stellar.expert/explorer/testnet/tx/eddb44924973fc7116895d7ef60ee3e156750862e6050589e66b8575bd449d53) |
| Vault | [`CBX2RDIG…`](https://stellar.expert/explorer/testnet/contract/CBX2RDIGSEEPYCG6LPYLWLNXQIZV23KHL5FI4DJJI3YYPT4LVECP2EFD) | It paid the rent during the lock, [`fa2713c4`](https://stellar.expert/explorer/testnet/tx/fa2713c46402efa894c3787c89ce729d2d565d46cb836762f270b576481dd899) |
| Passkey verifier | [`CDO6Y7DW…`](https://stellar.expert/explorer/testnet/contract/CDO6Y7DWXC2KIZCRFQWFDK36C4JQLSTYTWBNIDIVFXKZLCNH34VOMO5P) | A Stellar key and a passkey paid 500 test XLM to someone new on the live site, [`dadd6264`](https://stellar.expert/explorer/testnet/tx/dadd6264dd745b6370f742e265c29ee23ab0b6af952cb21a8915c16be890d683). A browser's test authenticator held the passkey |
| Ed25519 verifier | [`CBJBYKKE…`](https://stellar.expert/explorer/testnet/contract/CBJBYKKEIRACEQPK6L4YJQSRKE43CJ4KZIMTEXRWXHFG5JORBVMN4UFS) | [subscribe.mjs](../examples/subscribe/subscribe.mjs) gave an existing account a second device and paid with both, [`28c90d35`](https://stellar.expert/explorer/testnet/tx/28c90d35558ee5fa3bff6b62a24a8797f9b5c3e973e87fcc30191d60ab55e01b) |

| Package | Role | What happened to it |
|---|---|---|
| [`fusebell`](https://www.npmjs.com/package/fusebell) | The CLI | Version 1.0.3 was published from [publish.yml](../.github/workflows/publish.yml) with npm's publish record. `npx fusebell check fusebell` shows it |
| [`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) | Our own package, two of three members approve it | [Linked to the team's account](https://stellar.expert/explorer/testnet/tx/81beb3c3a1fd40783200b460eb1cd015d7f4240e64d0f2b4db20982d255cdc54) with npm's signature, [200 XLM bounty](https://stellar.expert/explorer/testnet/tx/51debd8fae0274546e5bea2ba878130933c37c21e91a9b86f4974df27a1c2e7e), [version 1.0.3 approved](https://stellar.expert/explorer/testnet/tx/29270f195fd6021039947e2b62f784e971034eb212388a1ee96993626c3c9d7d) |
| [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) | A dependency we watch | A false claim against 17.5.0 was refuted with its real publish record, [`76f50b4b`](https://stellar.expert/explorer/testnet/tx/76f50b4bd781afb8e86b7d4b55c1537707755127a1aa242cf9e31c287f6bd3be) |

## Transactions

The main registry, with its real waiting times: 30 minutes to disprove a claim, 24 hours for a queued payment.

<!-- transactions -->
| What happened | Transaction |
|---|---|
| Accounts ready, the theft is still valid | [`5db90afe`](https://stellar.expert/explorer/testnet/tx/5db90afeb93cf855698f8f710765dbd5cb80cc1f07e1168f52d9fba395686bec) |
| npm's real signature on @nx/devkit 21.5.0 claimed | [`caa6e457`](https://stellar.expert/explorer/testnet/tx/caa6e457c7a75012ed06fb86be868889ee758c31ed32a03d32563fa0ae33abb8) |
| Thief's transfer from the vault, refused | [`eddb4492`](https://stellar.expert/explorer/testnet/tx/eddb44924973fc7116895d7ef60ee3e156750862e6050589e66b8575bd449d53) |
| Same theft without Fusebell, paid | [`0960d6e8`](https://stellar.expert/explorer/testnet/tx/0960d6e84f62dded9ca54008da3e7316dabfcfaa083585e43177fea215da4230) |
| Rent to a saved recipient during the lock, paid | [`fa2713c4`](https://stellar.expert/explorer/testnet/tx/fa2713c46402efa894c3787c89ce729d2d565d46cb836762f270b576481dd899) |
| Claim settled after 30 minutes, bot paid | [`4daea219`](https://stellar.expert/explorer/testnet/tx/4daea219be65e92684bc285f93441014d88f0b14157e76b084d4ae2bd441d474) |
| False claim against a healthy release | [`af751cc5`](https://stellar.expert/explorer/testnet/tx/af751cc5967495958db306fffe09c7c8f5afb0382694c811309793ac90de00a0) |
| The false claim refuted, deposit lost | [`76f50b4b`](https://stellar.expert/explorer/testnet/tx/76f50b4bd781afb8e86b7d4b55c1537707755127a1aa242cf9e31c287f6bd3be) |
| Unapproved release of our own package reported | [`a648073b`](https://stellar.expert/explorer/testnet/tx/a648073b88b047bb5dfab74c812d37988b12c7cfe1c9db3cb8ad08a2dc24ea87) |
<!-- /transactions -->

`npm run evidence` made all but the last one, which is [a real release on npm](#our-own-package). `npm run judge` repeats them with new accounts and shorter waiting times, and prints a link for each.

npm deleted the malicious `@nx/devkit` 21.5.0 within hours in August 2025. We use its public name, version, digest and signature, never its files. The team's list of known releases was made as if this one were not published yet.

We chose this package because the dependency rule fits it: its last 50 stable releases all have a publish record. An earlier run [proved the hijacked axios 1.14.1](https://stellar.expert/explorer/testnet/tx/f553e8cd18964a7c708ac81244e2e8eb1fd3d92f018f8b3412f53e577ad54974). Fusebell would not offer the rule for axios today, because 88% of its last 50 releases have a record and the bar is 90%.

**What this does not show.** The vaults, the thief and the bots in these transactions are ours. The npm signatures and publish records are real.

### Earlier registry

Contracts here cannot be changed, so a new version is a new contract. The registry was replaced on 24 December 2026, because a hunter who could not receive XLM [kept a claim open](decisions/0001-contract-rules.md#a-payment-that-fails). Everything proven on [the earlier one](https://stellar.expert/explorer/testnet/contract/CC6ACSIQLHHXO6HQZPXZIKSKGKGTTROM4Y4QVJD7NAX2UFCRK2R6EAT5) is still there:

| What happened | Transaction |
|---|---|
| @nx/devkit 21.5.0 claimed | [`af3680a0`](https://stellar.expert/explorer/testnet/tx/af3680a05aa90926bf08c90aade35e0984d82e423c31b4f86616980284d7ed4e) |
| Thief's transfer from the vault, refused | [`09fdd5be`](https://stellar.expert/explorer/testnet/tx/09fdd5be887ec36a642365d73efceb192f62edc7cdadaf37454b83b21114e90a) |
| Same theft without Fusebell, paid | [`d916d3ed`](https://stellar.expert/explorer/testnet/tx/d916d3ed5933486e656b80621b1e4af580dce96ab3262b1d11ad426c2af7bc06) |
| Rent to a saved recipient during the lock, paid | [`79045f40`](https://stellar.expert/explorer/testnet/tx/79045f4081698ebdcf7c1f68fcef7c3f7f445fff7a38fc35553542abfb66b499) |
| Claim settled after 30 minutes, bot paid | [`91aec7de`](https://stellar.expert/explorer/testnet/tx/91aec7de4b6f53034c9b51443d320351d50896d41146cd203a023f5a33db29c6) |
| False claim against a healthy release, and its refutation | [`e8037d54`](https://stellar.expert/explorer/testnet/tx/e8037d54d9b9c6657b72aac8c7982b9b053d9eda589ea420af39c21ea7849aae), [`0930639f`](https://stellar.expert/explorer/testnet/tx/0930639f1547302f9c5393c1e52e466b19757480a1b1bcbaebbcb665b273d05b) |
| Hijacked axios 1.14.1 settled | [`f553e8cd`](https://stellar.expert/explorer/testnet/tx/f553e8cd18964a7c708ac81244e2e8eb1fd3d92f018f8b3412f53e577ad54974) |
| Unapproved release of our own package reported | [`3b57ab50`](https://stellar.expert/explorer/testnet/tx/3b57ab504d7acea71be074d22c75e1377dc4a5e79c1132a2aa535465557bbd87) |

## Our own package

[`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) belongs to our team account on Stellar. On 24 December 2026 we published version 1.0.2, which no member had approved, to see what happens. npm listed it at 18:54:54 UTC.

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 18:54:59 | The hosted watcher sealed npm's signature | |
| 18:55:09 | It reported the release and earned 50 XLM, **15 seconds** after npm's own time | [`a648073b`](https://stellar.expert/explorer/testnet/tx/a648073b88b047bb5dfab74c812d37988b12c7cfe1c9db3cb8ad08a2dc24ea87) |
| 18:55:14 | A thief with one device of [an account that follows this package](https://stellar.expert/explorer/testnet/contract/CA7SZKQWOWXJ2QI3O3K5DSPDXCYPI5VOTKNLXUOPXNISVGNCYAGFD7HU) tried to take 50 XLM. **Refused**. Before the release, one device had [paid the same address](https://stellar.expert/explorer/testnet/tx/c63f09ff0625f822a650914814736cbe90f72f6e765665a83ea92b9e7c70ec71) | [`512dcb80`](https://stellar.expert/explorer/testnet/tx/512dcb80347bd08de175e5fe4a4959bb00cefe4092649f191ff321ef6df7089a) |
| 18:55:19 | The same device paid the rent to a saved recipient | [`af875937`](https://stellar.expert/explorer/testnet/tx/af875937a8ce9ceca9ce9e3776cd18100e16e421eff24156c3f768e4f983bdfa) |
| 18:55:24 | Two team members closed the incident | [`7166305b`](https://stellar.expert/explorer/testnet/tx/7166305b80306ca62d8c4016016e1451031525a4b4fddd87cfe0d099d427ce89) |
| 18:55:29 | The user unlocked the account with two devices | [`15fb48d5`](https://stellar.expert/explorer/testnet/tx/15fb48d56972d872949e29dfa4369f7299c5d0108429890a37fd48a9555afb03) |
| 18:55:34 | One device can make small payments again | [`3ba59054`](https://stellar.expert/explorer/testnet/tx/3ba5905445a7e7716a8d90f4ffaccf8289315239c89845eb2104a942702a55ff) |

**The approved release stayed quiet.** Two members had [approved version 1.0.3](https://stellar.expert/explorer/testnet/tx/29270f195fd6021039947e2b62f784e971034eb212388a1ee96993626c3c9d7d) at 18:47:59, after each rebuilt it from source. npm listed that very file at 19:09:55, once the approval counted. Both watchers ran again within the next seven minutes, reported `ok`, and the count stayed at one incident.

Nobody started the watcher by hand. It wakes once a minute, so other releases can take a minute longer. npm accepts an upload a few minutes before it lists the release. We do not count that time, because no watcher can see the release before npm lists it. The account, its user and the thief are ours. `npm run evidence:own -- <version>` records such a run.

It was the second time. On the [earlier registry](#earlier-registry), version 1.0.0 went out by mistake less than six minutes after its approval, which counts only after 15. The same watcher reported it after 14 seconds.

## Cost

This proof took three transactions: 0.0007 XLM to seal it, 0.0347 to claim and 0.0155 to settle, together 0.05 XLM. The bot sent the first two. Anyone may send the last one, and here another account did. The bot got its deposit back and 50 XLM as the bounty.

## Signatures

The contract's own check runs over 2,016 real signatures from npm, made with its current and its retired key. Then each is tried again four times, with one changed character in the name, the version, the digest or the signature: 8,064 altered copies.

```sh
cargo test -p fusebell-registry bulk -- --nocapture
npm run judge -- --offline     # the signatures again, without Rust
```

The same contract accepts npm's signatures on 20 malicious releases from known attacks. Two of them carry two signatures, so the [list](../contracts/registry/testdata/hijacked_releases.tsv) has 22 rows. This shows that npm signed these files and that the registry can check it. It does not show that Fusebell would have caught every attack: that takes a team or a rule that covers the package.

```sh
cargo test -p fusebell-registry every_known_hijack_pays
```

## False alarms

How often would the dependency rule have accused a healthy release?

- **Packages.** 71 packages, chosen for their downloads and their use in wallets, not for their result. The list is in [the script](../scripts/measure/dependency-rule.mjs).
- **Releases.** Up to 50 latest stable releases of each, counted from its first one with a publish record: 1,066 in all.
- **Offered.** Fusebell offers the rule from 90% coverage and ten releases on. 27 packages pass, with 827 releases.
- **Result.** 4 of these 827 releases have no publish record, which is 0.5%. Each would have been a false alarm.

Measured on 23 December 2026 (UTC). Repeat it with `npm run build && node scripts/measure/dependency-rule.mjs`. The numbers move as packages publish.

**Limits.** The rate is measured on past releases of the packages that pass the bar, so it is low partly by selection. It says nothing about packages outside the list. Hijacked releases that npm deleted are not counted.
