# Evidence

Everything here happened on Stellar testnet and can be repeated. Raw data: [evidence.json](evidence.json), signed copies of all transactions in [transactions.json](transactions.json), [dependency-rule.json](measurements/dependency-rule.json), [stellar-packages.json](measurements/stellar-packages.json) and the [test data](../contracts/registry/testdata).

## Everything in use, and one thing it did

| Contract | Address | What happened there |
|---|---|---|
| Registry | [`CDZCVMIA…`](https://stellar.expert/explorer/testnet/contract/CDZCVMIAM7AN5E553H4E2HJQ3BZWZSSXR3EN754HPLMD557ODFZ4LVL2) | The @nx/devkit claim was settled and the bot paid, [`055218d3`](https://stellar.expert/explorer/testnet/tx/055218d3197b9e69e0ded0daaa78524c98e908c7d9d3d213bcdd8bb030112b8a) |
| Registry for the site's replay | [`CASPT44F…`](https://stellar.expert/explorer/testnet/contract/CASPT44FBIB2XSU3BVUNGLRYRCC5C6X6ZW56YHWOJZZC5H3CLUPY3UJ5) | The run the site plays when it opens ended with the bounty, [`19cb1742`](https://stellar.expert/explorer/testnet/tx/19cb1742b930d6457acc868420c277b67e97238e752755af4558fa57467f5d32) |
| Account policy | [`CCXZMRZN…`](https://stellar.expert/explorer/testnet/contract/CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX) | It refused the thief's transfer, [`58f73221`](https://stellar.expert/explorer/testnet/tx/58f73221a6e5e3fffec403d1079baf2059b747c4ded5e938f678584a431e2b13) |
| Vault | [`CC574DKV…`](https://stellar.expert/explorer/testnet/contract/CC574DKVTJIEFRXCPNFBTDDOSDHXOPYNF5PVQZWBZZPIP5PQAXQCGZNT) | It paid the rent during the lock, [`f6ef5147`](https://stellar.expert/explorer/testnet/tx/f6ef51479667bcc139710d18337c67cf40f2155cc337f5f09d66c24210ed79d8) |
| Passkey verifier | [`CDO6Y7DW…`](https://stellar.expert/explorer/testnet/contract/CDO6Y7DWXC2KIZCRFQWFDK36C4JQLSTYTWBNIDIVFXKZLCNH34VOMO5P) | Someone outside the team, whom we invited, built a vault on the live site with their own Varial (formerly Freighter) key and passkey, and paid 500 test XLM to a new address with both, [`99f2a48b`](https://stellar.expert/explorer/testnet/tx/99f2a48b382ef52681c01f40d7b66bb91fe11b46e7e5de2356f8a1b5abe6d203) |
| Ed25519 verifier | [`CBJBYKKE…`](https://stellar.expert/explorer/testnet/contract/CBJBYKKEIRACEQPK6L4YJQSRKE43CJ4KZIMTEXRWXHFG5JORBVMN4UFS) | [subscribe.mjs](../examples/subscribe/subscribe.mjs) gave an existing account a second device and paid with both, [`b4857259`](https://stellar.expert/explorer/testnet/tx/b4857259e1513ca14f9315d02698773551bab1c5ab48ee09b3f41d4ffd3c8bcd) |

| Package | Role | What happened to it |
|---|---|---|
| [`fusebell`](https://www.npmjs.com/package/fusebell) | The CLI | Every version since 1.0.2 was published from [publish.yml](../.github/workflows/publish.yml) with npm's publish record. The latest is 1.1.0. `npx fusebell check fusebell` shows it. The package is [linked to the team's account](https://stellar.expert/explorer/testnet/tx/33adf64f5ba702429576e023333eb4c976f9c264e07bbe0958a8c1021daea8fc) with npm's signature and has a [50 XLM bounty](https://stellar.expert/explorer/testnet/tx/feb50660390ff2784e815587a8c26b36bf2fcc00255d16f4595211e8077fb3bb). Two of the team's three keys [approved 1.1.0](https://stellar.expert/explorer/testnet/tx/76cf80558e579310ce56eeb0745f2d8102ddb26439678a8f471e8d92c6b88e9f) before npm listed it |
| [`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) | Our own package, two of three members approve it | [Linked to the team's account](https://stellar.expert/explorer/testnet/tx/ba99c1d77949c3d64348e427a0d984febb34e53aed3f9000901b1a46fd20e40b) with npm's signature, [200 XLM bounty](https://stellar.expert/explorer/testnet/tx/ecd29c3003a02f038c80d575fcbf9a548af4366463ccbdc76e19a6cde687527c), [version 1.0.5 approved](https://stellar.expert/explorer/testnet/tx/c0138d64cd7ce8b5216de1db1cafd8c0044d1a7a058d679854d7901a258859a5) |
| [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) | A dependency we watch | A false claim against 17.5.0 was refuted with the build record of its own repository, [`c26c8b2d`](https://stellar.expert/explorer/testnet/tx/c26c8b2dfafa037546f12b01941eed43d958e334f6fb8bb1fa5d0639132361ff) |
| [`fusebell-demo-dependency`](https://www.npmjs.com/package/fusebell-demo-dependency) | A dependency that only this repository may build | [Registered](https://stellar.expert/explorer/testnet/tx/0589a3e061323d0edbdbec2508914616503805da8f26258dead711a3a9579072) with a [100 XLM bounty](https://stellar.expert/explorer/testnet/tx/a0eb4409903319b57c23ce821e535e7af5f3b2812d2ee1490fc1919deb27bbfd). Each of its two incidents paid half of it. The release from another repository [was proven](#a-release-from-another-repository), [`f7a355e9`](https://stellar.expert/explorer/testnet/tx/f7a355e9da97accf10bacf9e31361de628c237bddb1d177172e2b415d973785d) |

## Transactions

The main registry, with its real waiting times: 30 minutes to disprove a claim, 24 hours for a queued payment.

<!-- transactions -->
| What happened | Transaction |
|---|---|
| Accounts ready, the theft is still valid | [`1eb4b3f8`](https://stellar.expert/explorer/testnet/tx/1eb4b3f8ee564747b685a20230dc7c346dab9622e8b6a32dcdc53168e2251908) |
| npm's real signature on @nx/devkit 21.5.0 claimed | [`94cd86ab`](https://stellar.expert/explorer/testnet/tx/94cd86ab8d880eadb3c93ada8899fe6e46aa81b6e5efad959f63d61516c2f258) |
| Thief's transfer from the vault, refused | [`58f73221`](https://stellar.expert/explorer/testnet/tx/58f73221a6e5e3fffec403d1079baf2059b747c4ded5e938f678584a431e2b13) |
| Same theft without Fusebell, paid | [`0de29b8e`](https://stellar.expert/explorer/testnet/tx/0de29b8e90c67dcb5736191c6e045f76dee010d9dafc93ed88cebb51c111cd66) |
| Rent to a saved recipient during the lock, paid | [`f6ef5147`](https://stellar.expert/explorer/testnet/tx/f6ef51479667bcc139710d18337c67cf40f2155cc337f5f09d66c24210ed79d8) |
| Claim settled after 30 minutes, bot paid | [`055218d3`](https://stellar.expert/explorer/testnet/tx/055218d3197b9e69e0ded0daaa78524c98e908c7d9d3d213bcdd8bb030112b8a) |
| False claim against a healthy release | [`5766dac5`](https://stellar.expert/explorer/testnet/tx/5766dac5242382e83bcea78c08a5770d10cd8a3d2482f2fece89da5fbeb10de8) |
| The false claim refuted, deposit lost | [`c26c8b2d`](https://stellar.expert/explorer/testnet/tx/c26c8b2dfafa037546f12b01941eed43d958e334f6fb8bb1fa5d0639132361ff) |
| Unapproved release of our own package reported | [`5c797346`](https://stellar.expert/explorer/testnet/tx/5c797346c167e79a56236d09dff85c4e89db7adcb356d867057d6efb6c161519) |
<!-- /transactions -->

`npm run evidence` made all but the last one, which is [a real release on npm](#our-own-package). `npm run judge` repeats them with new accounts and shorter waiting times, and prints a link for each.

npm deleted the malicious `@nx/devkit` 21.5.0 within hours in August 2025. We use its public name, version, digest and signature, never its files. The team's list of known releases was made as if this one were not published yet.

We chose this package because the dependency rule fits it: its last 50 stable releases all have a publish record. An earlier run [proved the hijacked axios 1.14.1](https://stellar.expert/explorer/testnet/tx/f553e8cd18964a7c708ac81244e2e8eb1fd3d92f018f8b3412f53e577ad54974). The rule opens for a package at 90% coverage. axios is at 88%.

**Who is who.** We play the user, the thief and the bots with test accounts of our own. The npm signatures and publish records are real.

### Earlier registries

Contracts here cannot be changed, so a new version is a new contract. Everything proven on an earlier one is still there. The account policy stayed the same contract throughout.

**24 and 25 December 2026, [`CAOF2LD2…`](https://stellar.expert/explorer/testnet/contract/CAOF2LD2JR7S2ERFUMP3AFVHCDTM2WMHIPHNJBJOWCZI7M6RIOSUZGLH).** Its dependency rule accepted npm's publish record from any repository. The present one accepts only [the package's own](decisions/0002-build-repository.md).

| What happened | Transaction |
|---|---|
| @nx/devkit 21.5.0 claimed | [`caa6e457`](https://stellar.expert/explorer/testnet/tx/caa6e457c7a75012ed06fb86be868889ee758c31ed32a03d32563fa0ae33abb8) |
| Thief's transfer from the vault, refused | [`eddb4492`](https://stellar.expert/explorer/testnet/tx/eddb44924973fc7116895d7ef60ee3e156750862e6050589e66b8575bd449d53) |
| Same theft without Fusebell, paid | [`0960d6e8`](https://stellar.expert/explorer/testnet/tx/0960d6e84f62dded9ca54008da3e7316dabfcfaa083585e43177fea215da4230) |
| Rent to a saved recipient during the lock, paid | [`fa2713c4`](https://stellar.expert/explorer/testnet/tx/fa2713c46402efa894c3787c89ce729d2d565d46cb836762f270b576481dd899) |
| Claim settled after 30 minutes, bot paid | [`4daea219`](https://stellar.expert/explorer/testnet/tx/4daea219be65e92684bc285f93441014d88f0b14157e76b084d4ae2bd441d474) |
| False claim against a healthy release, and its refutation | [`af751cc5`](https://stellar.expert/explorer/testnet/tx/af751cc5967495958db306fffe09c7c8f5afb0382694c811309793ac90de00a0), [`76f50b4b`](https://stellar.expert/explorer/testnet/tx/76f50b4bd781afb8e86b7d4b55c1537707755127a1aa242cf9e31c287f6bd3be) |
| Unapproved release 1.0.2 of our own package reported | [`a648073b`](https://stellar.expert/explorer/testnet/tx/a648073b88b047bb5dfab74c812d37988b12c7cfe1c9db3cb8ad08a2dc24ea87) |
| The site's earlier recording, on [`CAQWRXEG…`](https://stellar.expert/explorer/testnet/contract/CAQWRXEG7HH532JRYZGZTWTTLNOSZUEMYMR3PRJJTGXI7SJSVDUJ4RZQ): bot paid | [`d3236960`](https://stellar.expert/explorer/testnet/tx/d32369602188acd533fedfa2fd12ca98ee6f15541ab2f7e9c9066cbddd347dc6) |

**Until 24 December 2026, [`CC6ACSIQ…`](https://stellar.expert/explorer/testnet/contract/CC6ACSIQLHHXO6HQZPXZIKSKGKGTTROM4Y4QVJD7NAX2UFCRK2R6EAT5).** After it, the registry [settles every claim](decisions/0001-contract-rules.md#a-payment-that-fails), whatever state the hunter's account is in.

| What happened | Transaction |
|---|---|
| @nx/devkit 21.5.0 claimed | [`af3680a0`](https://stellar.expert/explorer/testnet/tx/af3680a05aa90926bf08c90aade35e0984d82e423c31b4f86616980284d7ed4e) |
| Thief's transfer from the vault, refused | [`09fdd5be`](https://stellar.expert/explorer/testnet/tx/09fdd5be887ec36a642365d73efceb192f62edc7cdadaf37454b83b21114e90a) |
| Same theft without Fusebell, paid | [`d916d3ed`](https://stellar.expert/explorer/testnet/tx/d916d3ed5933486e656b80621b1e4af580dce96ab3262b1d11ad426c2af7bc06) |
| Rent to a saved recipient during the lock, paid | [`79045f40`](https://stellar.expert/explorer/testnet/tx/79045f4081698ebdcf7c1f68fcef7c3f7f445fff7a38fc35553542abfb66b499) |
| Claim settled after 30 minutes, bot paid | [`91aec7de`](https://stellar.expert/explorer/testnet/tx/91aec7de4b6f53034c9b51443d320351d50896d41146cd203a023f5a33db29c6) |
| False claim against a healthy release, and its refutation | [`e8037d54`](https://stellar.expert/explorer/testnet/tx/e8037d54d9b9c6657b72aac8c7982b9b053d9eda589ea420af39c21ea7849aae), [`0930639f`](https://stellar.expert/explorer/testnet/tx/0930639f1547302f9c5393c1e52e466b19757480a1b1bcbaebbcb665b273d05b) |
| Hijacked axios 1.14.1 settled | [`f553e8cd`](https://stellar.expert/explorer/testnet/tx/f553e8cd18964a7c708ac81244e2e8eb1fd3d92f018f8b3412f53e577ad54974) |
| Unapproved release 1.0.0 of our own package reported | [`3b57ab50`](https://stellar.expert/explorer/testnet/tx/3b57ab504d7acea71be074d22c75e1377dc4a5e79c1132a2aa535465557bbd87) |

## Our own package

[`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) belongs to our team account on Stellar. On 25 December 2026 we published version 1.0.4, which nobody had approved on Stellar, to see what happens. npm listed it at 20:28:43 UTC.

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 20:28:59 | The hosted watcher sealed npm's signature | [`b6f13179`](https://stellar.expert/explorer/testnet/tx/b6f13179f18dfc8d60a6a6aed657a279db31accd741efc03f644015f8f78105a) |
| 20:29:09 | It reported the release and earned 50 XLM, **26 seconds** after npm's own time | [`5c797346`](https://stellar.expert/explorer/testnet/tx/5c797346c167e79a56236d09dff85c4e89db7adcb356d867057d6efb6c161519) |
| 20:29:14 | A thief with one device of [an account that follows this package](https://stellar.expert/explorer/testnet/contract/CC6WSN764EG5CVD4ZFJNXRTHKAIADLKFO3MDP4UV2VLCF4GRSRZUCPLH) tried to take 50 XLM. **Refused**. Before the release, one device had [paid the same address](https://stellar.expert/explorer/testnet/tx/801180a4db109c4b6b1bd6183fa588ea1bfca07e081127b29ac8765f49cc5470) | [`73144cbd`](https://stellar.expert/explorer/testnet/tx/73144cbd29bc9017d42d8a33e79e5a216f50c8db2de333524022db1a2c8cc85e) |
| 20:29:19 | The same device paid the rent to a saved recipient | [`979ad220`](https://stellar.expert/explorer/testnet/tx/979ad22026f9d6f2f79f5098aabfae3a59e9320535adca90fc187ddd3762d125) |
| 20:29:24 | The team's account closed the incident, signed by two of its three keys | [`068746b4`](https://stellar.expert/explorer/testnet/tx/068746b4af32a9d3d6839180a6327a1e2b112b5fc4a0a4e86a9981ead4887e3b) |
| 20:29:29 | The user unlocked the account with two devices | [`be7d7638`](https://stellar.expert/explorer/testnet/tx/be7d7638274b596368d57bb162c5aab0047f498a4b2643c28e93f18903532700) |
| 20:29:34 | One device can make small payments again | [`b9f0f160`](https://stellar.expert/explorer/testnet/tx/b9f0f1609c85b7fb8c44e39e9ed166a4331ad36a4ffa2d68736eb39c5c052ba3) |

**The approved release stayed quiet.** Two of the team's three keys had [approved version 1.0.5](https://stellar.expert/explorer/testnet/tx/c0138d64cd7ce8b5216de1db1cafd8c0044d1a7a058d679854d7901a258859a5) at 20:39:09. Before each signature, the release was rebuilt from source and compared. npm listed that very file at 23:25:39, long after the approval counted. Both watchers ran again within two minutes and reported `ok`, and the count stayed at one incident.

Nobody started the watcher by hand. It wakes once a minute. The clock starts when npm lists the release, the first moment anyone can see it. The account, its user and the thief are ours. `npm run evidence:own -- <version>` records such a run.

It was the third catch. On the [earlier registries](#earlier-registries), the same watcher reported version 1.0.0 after 14 seconds, whose approval did not count yet, and the unapproved 1.0.2 after 15 seconds.

## A release from another repository

[`fusebell-demo-dependency`](https://www.npmjs.com/package/fusebell-demo-dependency) is a harmless package of ours that plays a wallet's dependency. Its record on Stellar names the one repository that may build it, [`taqume/fusebell`](https://github.com/taqume/fusebell), GitHub's number 1509269999. We then released version 1.0.2 from [another repository](https://github.com/taqume/fusebell-other-repo), number 1511920610, as a thief would. npm listed it on 25 December 2026 at 23:54:02 UTC.

npm says its record is valid:

```
$ npm audit signatures
1 package has a verified registry signature
1 package has a verified attestation
```

The registry does not count it:

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 23:55:59 | The hosted watcher sealed npm's signature | [`3ef6be71`](https://stellar.expert/explorer/testnet/tx/3ef6be713729586de2ef7c1ce9968e4b35e34c1c0ad35303e77b267413c75ad1) |
| 23:56:09 | It claimed the release, 2 minutes and 7 seconds after npm listed it. It wakes once a minute, and it leaves npm a minute to show a build record first | [`d6b04c7d`](https://stellar.expert/explorer/testnet/tx/d6b04c7dd5038294841bf8eaeb4f5a7e87ead74c8d04e4daad496baac5eda849) |
| 00:00:39 | We showed the registry npm's valid record of this release. **Refused**, `InvalidBuildProof` | [`22f0dd56`](https://stellar.expert/explorer/testnet/tx/22f0dd56d61254aa933138ca9bbafa5f5019cdc10dec450e523f245fca24b09f) |
| 00:26:19 | Nobody could refute the claim in 30 minutes, and the bot was paid 50 XLM | [`f7a355e9`](https://stellar.expert/explorer/testnet/tx/f7a355e9da97accf10bacf9e31361de628c237bddb1d177172e2b415d973785d) |
| 00:26:24 | The team's account closed the incident | [`045ec7fb`](https://stellar.expert/explorer/testnet/tx/045ec7fb63c6722269b2f7d73246f500fbddbfa1434af24b237cddc62670e051) |

**The release from the right repository stayed quiet.** Version 1.0.1 was [built in `taqume/fusebell`](https://github.com/taqume/fusebell/actions/runs/51866281703), and npm listed it at 23:48:44. The [second watcher](https://github.com/taqume/fusebell/actions/runs/51866777814) read its record and found it in order. Nobody claimed it.

Version 1.0.0, the package's first, was published by hand and has no build record at all, so the watcher [caught it as well](https://stellar.expert/explorer/testnet/tx/6e660a2ce85b5363542ea7d02fbd401e59ba31306e726bc887d60558484006ae). That claim was [settled](https://stellar.expert/explorer/testnet/tx/4da1272108499007bd09f33509b1bed62f55b8ace6b690e5afb544fcee2fbeed) and the incident [closed](https://stellar.expert/explorer/testnet/tx/b6970360f8c27e31e734899b8fc65e4a2f4e17df2fe694a7ecfdb7fc31730444) before the one above.

## A cancelled payment

A thief with one device may announce a large payment, because announcing pays nothing. The owner sees it waiting and takes it back with both devices. On 26 December 2026 we tried it on the main policy contract with [a new account](https://stellar.expert/explorer/testnet/contract/CAVAWVG73YOUQYU7TIH42OYUJBFDZHYFZ7H2IQVV6RF7E47NG37RCZLU), whose queue waits 15 seconds instead of 24 hours. Each theft was signed while it was valid and sent after the cancellation.

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 17:09:40 | The thief announced 1,000 XLM with the stolen device | [`ecc5c00e`](https://stellar.expert/explorer/testnet/tx/ecc5c00ebefdb38aba910a9f88a9d49ad97b0f901a234659b118f2d5e1ff847d) |
| 17:09:45 | The thief announced 3,000 XLM | [`0daf6e81`](https://stellar.expert/explorer/testnet/tx/0daf6e8156733a6dacf4c247f032de5932b4f83e7d084e1e9b9c3c80d35fa6c5) |
| 17:10:10 | The waiting time was over. The user cancelled the first payment with two devices | [`2c2b352d`](https://stellar.expert/explorer/testnet/tx/2c2b352db90ed64add5dae602f00caa1ce911506712d53d829a0bdce73a22679) |
| 17:10:15 | The thief sent it. **Refused**, `NotQueued` | [`19d1875b`](https://stellar.expert/explorer/testnet/tx/19d1875b903dceee6b97774b2aaabc33aae2ea0016b39e7d178b73e5b64ed9a1) |
| 17:10:20 | The user cancelled everything that still waited, with one call and two devices | [`25e6dcff`](https://stellar.expert/explorer/testnet/tx/25e6dcff2c0bf69f371e6ad4f6e875d9e9ff0709a83104c4b66f6498dd6f5722) |
| 17:10:25 | The thief sent the second payment. **Refused**, `NotQueued` | [`eab326e3`](https://stellar.expert/explorer/testnet/tx/eab326e36f3ee3809067791a0089c9aa8abdc1c3f195b10c3918bf54ed5eb3d8) |

One device alone could not cancel: the contract refused it before sending, `SecondDeviceRequired`. `npm run evidence:cancel` repeats all of it.

The live site does the same with a visitor's keys. In [this vault](https://stellar.expert/explorer/testnet/contract/CDRZ7PH5K2WQG3IFT7TKRWU7C24ZDETMTAEWZT5FWZTQFFJQULLPU6GN), a test key in Varial's place announced [one payment](https://stellar.expert/explorer/testnet/tx/70e54af208b5ba9e32446d01eb1407ab50bf8c56a6e52b11b9bc8364cb4c2410) and [another](https://stellar.expert/explorer/testnet/tx/cb6fe3fd739d47b45ff3723b9770813ba9f3607a67d9c47ead2c649bcb12c31d). A browser's test authenticator held the passkey. Then both devices cancelled [the first](https://stellar.expert/explorer/testnet/tx/b42353de1cb9c438f8e8741f28f8d9d685b58f8be7b28744ff652ecd7f837ea9) and [everything left](https://stellar.expert/explorer/testnet/tx/ab32d166093ba06d19a1d537b01d76c43f63c0cef0fd7fb8ab1a1aef65e0d0a3) through the separate approval page.

## A Smart Account Kit wallet

[Smart Account Kit](https://github.com/stellar/smart-account-kit) 0.11.1 made [this wallet](https://stellar.expert/explorer/testnet/contract/CADMGLTNKZ4AKJXC7O2QI55KT3GXPIGJ4NKBCM7UG5IWJCW6AHWDR5HK) on 24 December 2026 (UTC) in a browser. Its account contract and passkey verifier are the ones the kit recommends for testnet. Only the policy is ours. A browser's test authenticator held both passkeys.

| What happened | Transaction |
|---|---|
| Second passkey added | [`b4f7e71e`](https://stellar.expert/explorer/testnet/tx/b4f7e71e2177db87707c892c53bb68a808fbe68f53d85fe3d0da53dd19234c44) |
| Fusebell policy added | [`b9936b7c`](https://stellar.expert/explorer/testnet/tx/b9936b7c7d549daa756894d8e14d81ea3d355dc066257f67f3235bd08f255865) |
| 10 XLM to someone new, one passkey | [`d6ba71e3`](https://stellar.expert/explorer/testnet/tx/d6ba71e3b4514a8aff6ad2f396e7c692a0e877e714f814223a572126d01ad0d7) |
| 500 XLM to the same address, one passkey | Refused before sending: `NotQueued` |
| The same payment, both passkeys | [`07e4a28b`](https://stellar.expert/explorer/testnet/tx/07e4a28bb7d58eb138f0af7f10447cdc91eac4a6891fee5d632c98ad7eaeec6b) |

`npm run example:kit` repeats it with your own passkeys.

## Cost

This proof took three transactions: 0.0007 XLM to seal it, 0.0347 to claim and 0.0155 to settle, together 0.05 XLM. The bot sent the first two. Anyone may send the last one, and here another account did. The bot got its deposit back and 50 XLM as the bounty.

## Signatures

The contract's own check runs over 2,016 real signatures from npm, made with its current and its retired key. Then each is tried again four times, with one changed character in the name, the version, the digest or the signature: 8,064 altered copies.

```sh
cargo test -p fusebell-registry bulk -- --nocapture
npm run judge -- --offline     # the signatures again, without Rust
```

The same contract accepts npm's signatures on 20 malicious releases from known attacks. Two of them carry two signatures, so the [list](../contracts/registry/testdata/hijacked_releases.tsv) has 22 rows. npm signed these files, and the registry can check it. A subscribed account is protected once a team or a rule covers the package.

```sh
cargo test -p fusebell-registry every_known_hijack_pays
```

## False alarms

How often would the dependency rule have called a healthy release foreign?

- **Packages.** 71 packages, chosen for their downloads and their use in wallets, not for their result. The list is in [the script](../scripts/measure/dependency-rule.mjs).
- **Releases.** Up to 50 latest stable releases of each, counted from its first one with a publish record: 1,066 in all.
- **Offered.** Fusebell offers the rule from 90% coverage and ten releases on. 27 packages pass, with 827 releases.
- **Build records.** We read the records of the other 823 releases and checked every signature the way the contract does. All are right. No package ever changed its repository's number, although three of the repositories were renamed.
- **Result.** 6 of the 827 releases would have been false alarms, which is 0.7%. 4 have no record, and 2 have one in the [format of 2023](decisions/0002-build-repository.md), which the contract does not take.

Measured on 25 December 2026 (UTC). Repeat it with `npm run build && node scripts/measure/dependency-rule.mjs`. The numbers move as packages publish.

**Scope.** The rate holds for past releases of the packages that pass the bar, which is where the rule is offered. Releases that npm deleted are not in it.

## Packages built on Stellar

How many npm packages built on Stellar's SDK would show that a release came from somewhere else?

- **Packages.** We searched npm for ten terms such as `stellar`, `soroban` and `stellar wallet`, and kept what is or needs a Stellar SDK package and has at least 500 downloads a month: 209 packages.
- **No publish record.** The latest release of 155 has none. For 102 of them, npm also names a single account that can publish.
- **What it means.** The number says how hard a foreign release is to notice, not whether a package is safe. Several people may share one npm account.

Measured on 25 December 2026 (UTC). Repeat it with `npm run build && node scripts/measure/stellar-packages.mjs`. It reads metadata only, and [the result](measurements/stellar-packages.json) names no package.
