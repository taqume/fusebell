# Evidence

Everything here happened on Stellar testnet and can be repeated. Raw data: [evidence.json](evidence.json), signed copies of all transactions in [transactions.json](transactions.json), [dependency-rule.json](measurements/dependency-rule.json), [stellar-packages.json](measurements/stellar-packages.json) and the [test data](../contracts/registry/testdata).

## Everything in use, and one thing it did

| Contract | Address | What happened there |
|---|---|---|
| Registry | [`CBPRRTGC…`](https://stellar.expert/explorer/testnet/contract/CBPRRTGCPNJUMHGTF77BVTTTHVMT5ILJRLP4MBTT4HZUI4ATGWUJJH5R) | The @nx/devkit claim was settled and the bot paid, [`fba83571`](https://stellar.expert/explorer/testnet/tx/fba8357188fbc6ef5b4e8c13b44445f674598df55d6b597f7c35084f9d80e886) |
| Registry for the site's replay | [`CCAYZMND…`](https://stellar.expert/explorer/testnet/contract/CCAYZMNDHC7EBHOOIW4AZNCZYJLFJK3WJE7LXIAJUCYPF66N46T26IDE) | The run the site plays when it opens ended with the bounty, [`e6b7568e`](https://stellar.expert/explorer/testnet/tx/e6b7568ec071cc30309c17a711a4ff4839349eb0c8dd01192cb898c24fe3a4ee) |
| Account policy | [`CBH46K5V…`](https://stellar.expert/explorer/testnet/contract/CBH46K5V4FYFTU2DBV67DNFIAN7WQON3HL3546WA2PSGXCM3JB7IGVSV) | It refused the thief's transfer, [`ccbe8c4d`](https://stellar.expert/explorer/testnet/tx/ccbe8c4dde253dc8d97c8af613148939f2b4d8e0eac29ea84e2b2044f5336a58) |
| Vault | [`CAVAVASI…`](https://stellar.expert/explorer/testnet/contract/CAVAVASIBZVBCFC2FOSAPDYALVNPSV3WXQQLQ3TP7JTLTAESYQTRERYU) | It paid the rent during the lock, [`75fd3965`](https://stellar.expert/explorer/testnet/tx/75fd3965f2cfb8140be222acae3ead68fb567ec69e80ca85e41bfce1a471bccb) |
| Passkey verifier | [`CDO6Y7DW…`](https://stellar.expert/explorer/testnet/contract/CDO6Y7DWXC2KIZCRFQWFDK36C4JQLSTYTWBNIDIVFXKZLCNH34VOMO5P) | Someone outside the team, whom we invited, built a vault on the live site with their own Varial (formerly Freighter) key and passkey, and paid 500 test XLM to a new address with both, [`99f2a48b`](https://stellar.expert/explorer/testnet/tx/99f2a48b382ef52681c01f40d7b66bb91fe11b46e7e5de2356f8a1b5abe6d203). On 30 December 2026 the same person built a new vault with today's account policy and paid 500 test XLM with both, [`141e89e9`](https://stellar.expert/explorer/testnet/tx/141e89e9598be9cb9dda103cce51c4be846561434db92f950884955942a1f60b) |
| Ed25519 verifier | [`CBJBYKKE…`](https://stellar.expert/explorer/testnet/contract/CBJBYKKEIRACEQPK6L4YJQSRKE43CJ4KZIMTEXRWXHFG5JORBVMN4UFS) | [subscribe.mjs](../examples/subscribe/subscribe.mjs) gave an existing account a second device and paid with both, [`b4857259`](https://stellar.expert/explorer/testnet/tx/b4857259e1513ca14f9315d02698773551bab1c5ab48ee09b3f41d4ffd3c8bcd) |

| Package | Role | What happened to it |
|---|---|---|
| [`fusebell`](https://www.npmjs.com/package/fusebell) | The CLI | Every version since 1.0.2 was published from [publish.yml](../.github/workflows/publish.yml) with npm's publish record. The latest is 1.3.0. `npx fusebell check fusebell` shows it. The package is [linked to the team's account](https://stellar.expert/explorer/testnet/tx/6d87e592afedab0c7761b9e5c69f244e3650fd0b55821cc1765b00e6004fdfc6) with npm's signature and has a [50 XLM bounty](https://stellar.expert/explorer/testnet/tx/a0317720916612760754239b6be30d596aa77fe82be004a2cf11a52a6b24b6e0). Two of the team's three keys [approved 1.3.0](https://stellar.expert/explorer/testnet/tx/8e592276879ea62b603dd257875816cc6c4d3f2751be72e0debc67359b581d1d) before npm listed it, and the same file [in the registry before](https://stellar.expert/explorer/testnet/tx/40750145c8649a06c269d8e6c69829903e5fb1529b5ce659bc686ccea3005070). They had approved [1.2.0](https://stellar.expert/explorer/testnet/tx/5de08b24ad202c459884e0768efd03153e78cfe39518ff2aaa0e28deae5eb05e) and [1.1.0](https://stellar.expert/explorer/testnet/tx/76cf80558e579310ce56eeb0745f2d8102ddb26439678a8f471e8d92c6b88e9f) in time as well, each on the [registry of that day](#earlier-registries) |
| [`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) | Our own package, two of three members approve it | [Linked to the team's account](https://stellar.expert/explorer/testnet/tx/05c5b6d04026243af5ff954231ecba7a4246929b808a4009198724a78a3cbec0) with npm's signature, [300 XLM bounty](https://stellar.expert/explorer/testnet/tx/24c4938b3a5bb8d96fa870e0e8d8ce08916386b70e05a0faac7ee02f4b537d83). [Version 1.0.5](https://stellar.expert/explorer/testnet/tx/c0138d64cd7ce8b5216de1db1cafd8c0044d1a7a058d679854d7901a258859a5) was approved on the [registry of that day](#earlier-registries) |
| [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) | A dependency we watch | A false claim against 17.5.0 was refuted with the build record of its own repository, [`30fe8392`](https://stellar.expert/explorer/testnet/tx/30fe83928b1d887980ec9446ce1098cb4320bfabb880454c801d0e67ffa3c812). Half of the deposit, 25 XLM, went to the bot that brought it and half into the bounty |
| [`fusebell-demo-dependency`](https://www.npmjs.com/package/fusebell-demo-dependency) | A dependency that only this repository may build | [Registered](https://stellar.expert/explorer/testnet/tx/330681544bf2ad09b6d7bfaeecf2070a470462bd76280b821943d982c5f8fb01) with a [100 XLM bounty](https://stellar.expert/explorer/testnet/tx/0ce4240a48e231e2d14a4a55d769d0937cebc5c9a3d2a92874daeff9f0d47bdf). The release from another repository [was proven](#a-release-from-another-repository) and paid half of it, [`40cf90c5`](https://stellar.expert/explorer/testnet/tx/40cf90c51ff407ad1aec1e84beeb7be1dcbd0e7bdc4dfd2ff3bd5e2ae0f01c30) |

Each of the four has a guard, the team's third key, who can raise `panic` alone: [fusebell](https://stellar.expert/explorer/testnet/tx/38880c89aea8b281422935f06cf5ef5e12ba97552bc47b93784cad1179a489fc), [fusebell-demo-wallet](https://stellar.expert/explorer/testnet/tx/e13c214629787641d2a0ddf560d908940c61340cb3036f1effeb44fac8e0beec), [@stellar/stellar-sdk](https://stellar.expert/explorer/testnet/tx/77cc017b6edc7fd89d69ddf545007cf8db01b55b56fe260438a3c8ae676319ec), [fusebell-demo-dependency](https://stellar.expert/explorer/testnet/tx/533433daa1183af52641eb47a7e49f7aefbdd168402274ed24fe065c0da3ddf3).

## Transactions

The main registry, with its real waiting times: 30 minutes to disprove a claim, 24 hours for a queued payment.

<!-- transactions -->
| What happened | Transaction |
|---|---|
| Accounts ready, the theft is still valid | [`07b4333e`](https://stellar.expert/explorer/testnet/tx/07b4333e457f2c15b4aac45d1552fdb7f5fc4151d73cb498d15acf422395acc5) |
| npm's real signature on @nx/devkit 21.5.0 claimed | [`614552e0`](https://stellar.expert/explorer/testnet/tx/614552e036fbf34f051fc65882037f498460b5a22f8179b10886ca29c5b20779) |
| Thief's transfer from the vault, refused | [`ccbe8c4d`](https://stellar.expert/explorer/testnet/tx/ccbe8c4dde253dc8d97c8af613148939f2b4d8e0eac29ea84e2b2044f5336a58) |
| Same theft without Fusebell, paid | [`fe2b767c`](https://stellar.expert/explorer/testnet/tx/fe2b767c24147c6c87e2d5b4144b9639be80ea2ece2c19eeb845ad242010c463) |
| Rent to a saved recipient during the lock, paid | [`75fd3965`](https://stellar.expert/explorer/testnet/tx/75fd3965f2cfb8140be222acae3ead68fb567ec69e80ca85e41bfce1a471bccb) |
| Claim settled after 30 minutes, bot paid | [`fba83571`](https://stellar.expert/explorer/testnet/tx/fba8357188fbc6ef5b4e8c13b44445f674598df55d6b597f7c35084f9d80e886) |
| False claim against a healthy release | [`a77aaec5`](https://stellar.expert/explorer/testnet/tx/a77aaec5acde23e84201327cd6749c9691eb039f5b9f48f338ae736de9df1de7) |
| The false claim refuted, half of its deposit in the bounty | [`30fe8392`](https://stellar.expert/explorer/testnet/tx/30fe83928b1d887980ec9446ce1098cb4320bfabb880454c801d0e67ffa3c812) |
| Unapproved release of our own package reported | [`8497ec1e`](https://stellar.expert/explorer/testnet/tx/8497ec1e6751cc44600504b99dc931b1cb7b153b570d9e96b085a1f25ce2f909) |
<!-- /transactions -->

`npm run evidence` made all but the last one, which is [a real release on npm](#our-own-package). `npm run judge` repeats them with new accounts and shorter waiting times, and prints a link for each.

npm deleted the malicious `@nx/devkit` 21.5.0 within hours in August 2025. We use its public name, version, digest and signature, never its files. The team's list of known releases was made as if this one were not published yet.

We chose this package because the dependency rule fits it: its last 50 stable releases all have a publish record. An earlier run [proved the hijacked axios 1.14.1](https://stellar.expert/explorer/testnet/tx/f553e8cd18964a7c708ac81244e2e8eb1fd3d92f018f8b3412f53e577ad54974). The rule opens for a package at 90% coverage. axios is at 88%.

**Who is who.** We play the user, the thief and the bots with test accounts of our own. The npm signatures and publish records are real.

### Earlier registries

Contracts here cannot be changed, so a new version is a new contract. Everything proven on an earlier one is still there. The account policy was the same contract, [`CCXZMRZN…`](https://stellar.expert/explorer/testnet/contract/CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX), until 30 December 2026.

**26 to 30 December 2026, [`CA6DSMFA…`](https://stellar.expert/explorer/testnet/contract/CA6DSMFAIXCK5BXUB6OOU5LULWIJNV3R2XXUEIN27D4RO5WEF6C2QTVU).** The gate could not tell a proven release from a sound one, and one device could not cancel a payment. The [registry and policy of 30 December](decisions/0004-registry-and-policy-of-december-30.md) changed both, and more. The unapproved release 1.0.6 of our own package was caught here.

| What happened | Transaction |
|---|---|
| @nx/devkit 21.5.0 claimed | [`ed986140`](https://stellar.expert/explorer/testnet/tx/ed986140b3082cb8e92e5df6b2772def84646709676b9a95c7f610328fc620cb) |
| Thief's transfer from the vault, refused | [`a92d5c8c`](https://stellar.expert/explorer/testnet/tx/a92d5c8c3ed78c62a9b558170fee12d136a813f9f56bcb726780f9aa04e19cf5) |
| Same theft without Fusebell, paid | [`8bfb40b7`](https://stellar.expert/explorer/testnet/tx/8bfb40b7d19325d865a7fa014c4352c5f967eb4d51feceb323389dc782ebd705) |
| Rent to a saved recipient during the lock, paid | [`0d439770`](https://stellar.expert/explorer/testnet/tx/0d439770f748f78f513fb20aa18d65984c1ca805d1ef2f957de7b7ae2f760092) |
| Claim settled after 30 minutes, bot paid | [`f8a9235f`](https://stellar.expert/explorer/testnet/tx/f8a9235f58710b0e3d86e6435cf5c9515b717c8dbf70316df221edaa9fc11c71) |
| False claim against a healthy release, and its refutation | [`f690bc49`](https://stellar.expert/explorer/testnet/tx/f690bc491aeef482a2e6e2047e426b809ffe2d94130f2af9f43ba4b7dba1b9b5), [`3e3b0ba1`](https://stellar.expert/explorer/testnet/tx/3e3b0ba1bbe30ca9ddd43154d45846186fdcc4c5cdf4d78c63764d8b3004c917) |
| Release 1.0.2 of our demo dependency from another repository: sealed at 22:12:40, claimed at 22:12:50 | [`68069b9e`](https://stellar.expert/explorer/testnet/tx/68069b9e21696a727ed26b35b0d6457039c6a787f2092dd68e86ef0247efd955), [`7fe137d1`](https://stellar.expert/explorer/testnet/tx/7fe137d1f2d83078d463fffdb6aae9949d354084e2581eb6cdfa2e68b8df2d7e) |
| npm's valid record of that release, refused | [`96c8f82a`](https://stellar.expert/explorer/testnet/tx/96c8f82a1a3414b2fcf693f4a42dbfc4e06ade593091dee64bac6d9e0f7f165a) |
| That claim settled, bot paid, and the incident closed | [`0766f5df`](https://stellar.expert/explorer/testnet/tx/0766f5df76f704b352f06f9fb29fb487e00ebe71a3749ebb5388d5ed0ee4826a), [`9ee966eb`](https://stellar.expert/explorer/testnet/tx/9ee966eb34aaa360e05d751e79432aa56f9e17d65b36adc36bf14229eb441005) |
| Versions 1.2.0 and 1.3.0 of our CLI approved | [`5de08b24`](https://stellar.expert/explorer/testnet/tx/5de08b24ad202c459884e0768efd03153e78cfe39518ff2aaa0e28deae5eb05e), [`40750145`](https://stellar.expert/explorer/testnet/tx/40750145c8649a06c269d8e6c69829903e5fb1529b5ce659bc686ccea3005070) |
| Unapproved release 1.0.6 of our own package: listed by npm at 22:59:43, sealed at 23:00:00, reported at 23:00:10 | [`e0f1b220`](https://stellar.expert/explorer/testnet/tx/e0f1b2202b428261a34d3aa9520bd6c609be1cad0914c9c66e21608ce97157fb), [`3595245c`](https://stellar.expert/explorer/testnet/tx/3595245c1aee72af41723a0ea3995b9ce353c798b142a8c7a585bc4f2ce83465) |
| [An account that follows it](https://stellar.expert/explorer/testnet/contract/CDQAGDOKBEPG7EXNWWTHLR3X7I4L44ABHMS6BKNRU335SQAFESUMLQT5) refused a thief, who had [been paid before](https://stellar.expert/explorer/testnet/tx/3531e95c01ad2143bab8642d1213eae5db76a44d39583a229d893312e8258408), and paid the rent | [`73accb3a`](https://stellar.expert/explorer/testnet/tx/73accb3a37a5794a53f99b7c366c10db907e3ced5de4fe1cecf51ecf30fe7d25), [`f6f5a604`](https://stellar.expert/explorer/testnet/tx/f6f5a60457158da2a563b3dd0e7ae92910115d10be699331cd80c30e84bb7392) |
| That incident closed, the account unlocked with two devices, and a small payment with one | [`bea29b90`](https://stellar.expert/explorer/testnet/tx/bea29b909ceb5c884489eb74a0932eb362d059b1a3526949dbffba2fc112c2d3), [`98e6f04e`](https://stellar.expert/explorer/testnet/tx/98e6f04e5e756a03a5ebc044be9e4cf89d0042390382f9bba4eb6d4cd9619419), [`0e3275f9`](https://stellar.expert/explorer/testnet/tx/0e3275f93a55b8cf3200c81bd0f2ee0f7e199b0754fcd577ad93bd812a376695) |
| Two announced thefts cancelled, with both devices, and each refused afterwards | [`cd3ead9e`](https://stellar.expert/explorer/testnet/tx/cd3ead9e797e2240b2f9fa0aaa5d6ec2e646b6d92ff43a6a9b380147d3a0056c), [`b1b3ce1b`](https://stellar.expert/explorer/testnet/tx/b1b3ce1bbc83f944c6e2a42f269baab242f0714e14bb9f6d6977d70219e834a9), [`2b3f12c2`](https://stellar.expert/explorer/testnet/tx/2b3f12c2190d1b214dfc56fce02b6f14d65d4b6bb277a5345ca028cbe8f9b02f), [`f4802ae8`](https://stellar.expert/explorer/testnet/tx/f4802ae8fc012db8ad6639bcde3cefcf81ba11fdf5abb855c902c37bd8f5a0bc) |
| The site's earlier recording, on [`CCZDE43D…`](https://stellar.expert/explorer/testnet/contract/CCZDE43DK5UKEYI7V7EZ4K27PPYMVK3PXF7MZOWVRVSZIXRBUFI6BLCT): bot paid | [`0c092842`](https://stellar.expert/explorer/testnet/tx/0c092842948fa402d97ea00c3561e7afb7251fcc3fe66794a4071e7ff159768b) |

**25 and 26 December 2026, [`CDZCVMIA…`](https://stellar.expert/explorer/testnet/contract/CDZCVMIAM7AN5E553H4E2HJQ3BZWZSSXR3EN754HPLMD557ODFZ4LVL2).** Whoever refuted a false claim got the whole deposit. Every one since [keeps half of it](decisions/0003-split-deposit.md) for the bounty, so that a false claim always costs something.

| What happened | Transaction |
|---|---|
| @nx/devkit 21.5.0 claimed | [`94cd86ab`](https://stellar.expert/explorer/testnet/tx/94cd86ab8d880eadb3c93ada8899fe6e46aa81b6e5efad959f63d61516c2f258) |
| Thief's transfer from the vault, refused | [`58f73221`](https://stellar.expert/explorer/testnet/tx/58f73221a6e5e3fffec403d1079baf2059b747c4ded5e938f678584a431e2b13) |
| Same theft without Fusebell, paid | [`0de29b8e`](https://stellar.expert/explorer/testnet/tx/0de29b8e90c67dcb5736191c6e045f76dee010d9dafc93ed88cebb51c111cd66) |
| Rent to a saved recipient during the lock, paid | [`f6ef5147`](https://stellar.expert/explorer/testnet/tx/f6ef51479667bcc139710d18337c67cf40f2155cc337f5f09d66c24210ed79d8) |
| Claim settled after 30 minutes, bot paid | [`055218d3`](https://stellar.expert/explorer/testnet/tx/055218d3197b9e69e0ded0daaa78524c98e908c7d9d3d213bcdd8bb030112b8a) |
| False claim against a healthy release, and its refutation | [`5766dac5`](https://stellar.expert/explorer/testnet/tx/5766dac5242382e83bcea78c08a5770d10cd8a3d2482f2fece89da5fbeb10de8), [`c26c8b2d`](https://stellar.expert/explorer/testnet/tx/c26c8b2dfafa037546f12b01941eed43d958e334f6fb8bb1fa5d0639132361ff) |
| Unapproved release 1.0.4 of our own package reported, and a thief refused on an account that follows it | [`5c797346`](https://stellar.expert/explorer/testnet/tx/5c797346c167e79a56236d09dff85c4e89db7adcb356d867057d6efb6c161519), [`73144cbd`](https://stellar.expert/explorer/testnet/tx/73144cbd29bc9017d42d8a33e79e5a216f50c8db2de333524022db1a2c8cc85e) |
| Release 1.0.2 of our demo dependency from another repository: sealed at 23:55:59, claimed at 23:56:09 | [`3ef6be71`](https://stellar.expert/explorer/testnet/tx/3ef6be713729586de2ef7c1ce9968e4b35e34c1c0ad35303e77b267413c75ad1), [`d6b04c7d`](https://stellar.expert/explorer/testnet/tx/d6b04c7dd5038294841bf8eaeb4f5a7e87ead74c8d04e4daad496baac5eda849) |
| npm's valid record of that release, refused | [`22f0dd56`](https://stellar.expert/explorer/testnet/tx/22f0dd56d61254aa933138ca9bbafa5f5019cdc10dec450e523f245fca24b09f) |
| That claim settled, bot paid, and the incident closed | [`f7a355e9`](https://stellar.expert/explorer/testnet/tx/f7a355e9da97accf10bacf9e31361de628c237bddb1d177172e2b415d973785d), [`045ec7fb`](https://stellar.expert/explorer/testnet/tx/045ec7fb63c6722269b2f7d73246f500fbddbfa1434af24b237cddc62670e051) |
| The site's earlier recording, on [`CASPT44F…`](https://stellar.expert/explorer/testnet/contract/CASPT44FBIB2XSU3BVUNGLRYRCC5C6X6ZW56YHWOJZZC5H3CLUPY3UJ5): bot paid | [`19cb1742`](https://stellar.expert/explorer/testnet/tx/19cb1742b930d6457acc868420c277b67e97238e752755af4558fa57467f5d32) |

**24 and 25 December 2026, [`CAOF2LD2…`](https://stellar.expert/explorer/testnet/contract/CAOF2LD2JR7S2ERFUMP3AFVHCDTM2WMHIPHNJBJOWCZI7M6RIOSUZGLH).** Its dependency rule accepted npm's publish record from any repository. Every one since accepts only [the package's own](decisions/0002-build-repository.md).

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

[`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) belongs to our team account on Stellar. On 30 December 2026 we published five versions that nobody had approved on Stellar, to see how long the hosted watcher takes. These are all of them, in UTC:

| Version | npm listed it | Sealed | Proven on Stellar | Time | Transactions |
|---|---|---|---|---|---|
| 1.0.7 | 20:55:17 | 20:55:27 | 20:55:37 | **20 s** | [`e56e6351`](https://stellar.expert/explorer/testnet/tx/e56e6351919a19b3bb4ccef244013452b6a018ded3b8002aa0957555b45bda29), [`8497ec1e`](https://stellar.expert/explorer/testnet/tx/8497ec1e6751cc44600504b99dc931b1cb7b153b570d9e96b085a1f25ce2f909) |
| 1.0.8 | 20:59:54 | 20:59:57 | 21:00:07 | **13 s** | [`42b644ee`](https://stellar.expert/explorer/testnet/tx/42b644ee5c8973d580c393455e2850e5a065dd5225f5a2f42550ccfc48659c72), [`ee235276`](https://stellar.expert/explorer/testnet/tx/ee2352767e09305b3cd8d4c8e8b364714194cb9984ac1494f2581205fef443a7) |
| 1.0.9 | 21:03:30 | 21:03:42 | 21:03:52 | **22 s** | [`3177992a`](https://stellar.expert/explorer/testnet/tx/3177992ab468abce4d5652d325e999406fe3cb8237e37bfc3ffd5646c7407427), [`df5c7202`](https://stellar.expert/explorer/testnet/tx/df5c72025f0f79d2b3bbb377e3378823a3506e99cc93258e53e1ab22e9c843b0) |
| 1.0.10 | 21:06:03 | 21:06:07 | 21:06:17 | **13 s** | [`8888be04`](https://stellar.expert/explorer/testnet/tx/8888be04474bc05aef44dcf25c7f0e91955eea7b2644266c555481ea793f0336), [`00239369`](https://stellar.expert/explorer/testnet/tx/002393696ca52c2322bc23c3057ee1c9fc41bc38575c054340e88960db32a1d5) |
| 1.0.11 | 21:08:29 | 21:08:37 | 21:08:47 | **17 s** | [`889e9d96`](https://stellar.expert/explorer/testnet/tx/889e9d962b8a478b22e404e25dd1c7a7886bfc5e54ea3627913a39371ea723de), [`27da2188`](https://stellar.expert/explorer/testnet/tx/27da2188246854a092ec7c848d7472e81ee7c38e2fd4b693e4a995e7bbef8b6b) |

The median is 17 seconds and the longest 22. We did not choose the second at which we published, and we left none out. The clock starts at the time that npm's own package document gives, the first moment anyone can see the release. After each one, the team's account closed the incident.

An account followed the package during the first:

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 20:55:37 | The watcher reported version 1.0.7 and earned 50 XLM | [`8497ec1e`](https://stellar.expert/explorer/testnet/tx/8497ec1e6751cc44600504b99dc931b1cb7b153b570d9e96b085a1f25ce2f909) |
| 20:55:42 | A thief with one device of [the account](https://stellar.expert/explorer/testnet/contract/CCPA2PB5KIQL7M2KFWEADG2FYD5LPMN6ZJET5GRHOKXSIRDEH4PKXNWV) tried to take 50 XLM. **Refused**. Before the release, one device had [paid the same address](https://stellar.expert/explorer/testnet/tx/870063237271d84d4701e1788d4552170acde6742777f1be22d818c0a2c7b5fa) | [`c84f5bd0`](https://stellar.expert/explorer/testnet/tx/c84f5bd043669d06974f0afdaf802ab764d2c77395926796c9c6549ec8500108) |
| 20:55:47 | The same device paid the rent to a saved recipient | [`157e44eb`](https://stellar.expert/explorer/testnet/tx/157e44ebe332edd32dca3ead794307d4f7506a2743c7770ee08e868764bc35b8) |
| 20:55:52 | The team's account closed the incident, signed by two of its three keys | [`1f0aebb2`](https://stellar.expert/explorer/testnet/tx/1f0aebb2366e8c90a8c6882dc9c932f45dca93d2b67fe6f08d1c0fcebb78a15b) |
| 20:55:57 | The user unlocked the account with two devices | [`395a47ba`](https://stellar.expert/explorer/testnet/tx/395a47ba4e5a4b0f3bf48351d07d424746e2805d8434b6f369d3ba78d362b960) |
| 20:56:02 | One device can make small payments again | [`1fd1faa2`](https://stellar.expert/explorer/testnet/tx/1fd1faa220f8f97ec8292214731d3ed40930af5f087e97afde1d00d52d309319) |

Nobody started the watcher by hand. A Cloudflare Worker wakes it every minute, and as soon as npm's list of changes names the package. The account, its user and the thief are ours. `npm run evidence:own -- <version>` records such a run.

On the [earlier registries](#earlier-registries), where it woke only once a minute, the same watcher had reported version 1.0.0 after 14 seconds, whose approval did not count yet, and the unapproved 1.0.2, 1.0.4 and 1.0.6 after 15, 26 and 27.

**The approved release stayed quiet.** On an [earlier registry](#earlier-registries), two of the team's three keys had [approved version 1.0.5](https://stellar.expert/explorer/testnet/tx/c0138d64cd7ce8b5216de1db1cafd8c0044d1a7a058d679854d7901a258859a5) on 25 December at 20:39:09. Before each signature, the release was rebuilt from source and compared. npm listed that very file at 23:25:39, long after the approval counted. Both watchers ran again within two minutes and reported `ok`, and the count stayed at one incident.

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
| 19:43:07 | The watcher's program sealed npm's signature | [`58df08ec`](https://stellar.expert/explorer/testnet/tx/58df08ec6119e9778206fbd1ce64787fdb87006226ae491bd4ce6ff2dc340623) |
| 19:43:17 | It claimed the release | [`c9df6251`](https://stellar.expert/explorer/testnet/tx/c9df6251a2154a1f9d3ef720b508ae866a24a0833491645f68b9ee0ac2d3562b) |
| 19:43:27 | We showed the registry npm's valid record of this release. **Refused**, `InvalidBuildProof` | [`7c052f28`](https://stellar.expert/explorer/testnet/tx/7c052f28fe8461abc9ef1359c05a0bb900d52d4b77be66b0e98b9434770f8446) |
| 20:13:22 | Nobody could refute the claim in 30 minutes, and the bot was paid 50 XLM | [`40cf90c5`](https://stellar.expert/explorer/testnet/tx/40cf90c51ff407ad1aec1e84beeb7be1dcbd0e7bdc4dfd2ff3bd5e2ae0f01c30) |
| 20:13:27 | The team's account closed the incident | [`8e32214c`](https://stellar.expert/explorer/testnet/tx/8e32214ce0c37ef101a619e4723c20357138b5591c18bdea711301613b46809b) |

This is the present registry on 30 December 2026. The team registered the package with every version but 1.0.2 as known, and we ran the watcher's program once with a new account. Two [earlier registries](#earlier-registries) had come to the same result. On the day of the release, the hosted watcher claimed 1.0.2 by itself, 2 minutes and 7 seconds after npm listed it. Back then it woke once a minute, and it left npm a minute to show a build record first. Now a foreign record is claimed at once.

**The release from the right repository stayed quiet.** Version 1.0.1 was [built in `taqume/fusebell`](https://github.com/taqume/fusebell/actions/runs/51866281703), and npm listed it at 23:48:44. The [second watcher](https://github.com/taqume/fusebell/actions/runs/51866777814) read its record and found it in order. Nobody claimed it.

Version 1.0.0, the package's first, was published by hand and has no build record at all, so the watcher [caught it as well](https://stellar.expert/explorer/testnet/tx/6e660a2ce85b5363542ea7d02fbd401e59ba31306e726bc887d60558484006ae). That claim was [settled](https://stellar.expert/explorer/testnet/tx/4da1272108499007bd09f33509b1bed62f55b8ace6b690e5afb544fcee2fbeed) and the incident [closed](https://stellar.expert/explorer/testnet/tx/b6970360f8c27e31e734899b8fc65e4a2f4e17df2fe694a7ecfdb7fc31730444) before the one above.

## A hijacked build pipeline

A thief who controls a package's own pipeline gets the right build record for a bad release. That record cancels a true claim just as it cancels a false one. This is what a registered guard is for: one call locks every account that follows the package, and no record lifts that lock.

Row 15 of `npm run judge` plays it with new accounts and short waiting times. The healthy `@stellar/stellar-sdk` 17.5.0 stands in for the bad release, because its real record is what the contract accepts. On 26 December 2026:

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 23:25:45 | A bot claimed the release | [`453d29bb`](https://stellar.expert/explorer/testnet/tx/453d29bb96b9686d0e8f1033114302b873e277e4a4974fb9a0bf9347b076ac71) |
| 23:25:50 | The right repository's record cancelled the claim | [`b9f0fbd5`](https://stellar.expert/explorer/testnet/tx/b9f0fbd5af62882495ea784c71609948282bd32c29a9eff6ba9e9e7014892365) |
| 23:25:55 | A guard raised panic | [`2636d5d5`](https://stellar.expert/explorer/testnet/tx/2636d5d5002c7086ff9cbcb1910121aacf6d127c73be32f2f5e381662cc73c9f) |
| 23:26:00 | The thief sent 3,000 XLM, signed after the cancellation while it was valid. **Refused**, `Incident` | [`af40b6eb`](https://stellar.expert/explorer/testnet/tx/af40b6eb643808f8139a90d8176cb6ccc72a5354319895cc57285c4fd4577853) |
| 23:26:05 | 200 XLM to a saved recipient, one device. Paid | [`75ce98dc`](https://stellar.expert/explorer/testnet/tx/75ce98dc6d484b1ae34e4af4c555fb44bbf8ccd8cd791848e115fcf91910456a) |

[A test](../contracts/registry/src/tests/dependency.rs) covers the other order: a record that arrives while the lock is on changes nothing about it, `a_refutation_does_not_lift_a_guards_lock`.

## A cancelled payment

A thief with one device may announce a large payment, because announcing pays nothing. The owner sees it waiting and takes it back with one device, because [the thief may hold the other](decisions/0004-registry-and-policy-of-december-30.md). On 30 December 2026 we tried it on the main policy contract with [a new account](https://stellar.expert/explorer/testnet/contract/CDWNJBMMTYWKIXSGRKP3USEMUUVUN7HW4KLILLA2RE54276YEJRYMVDV), whose queue waits 15 seconds instead of 24 hours. Each theft was signed while it was valid and sent after the cancellation.

| Time (UTC) | What happened | Transaction |
|---|---|---|
| 19:41:47 | The thief announced 1,000 XLM with the stolen device | [`dc3cf5dc`](https://stellar.expert/explorer/testnet/tx/dc3cf5dcdabdebab6d89191a7e708cbcac2e840c06c60b1f288343a3af592233) |
| 19:41:52 | The thief announced 3,000 XLM | [`f815cd3d`](https://stellar.expert/explorer/testnet/tx/f815cd3d4b5babf0768d0bd077da4d3109f3c4ac41e763a9ae525d824f760144) |
| 19:42:17 | The waiting time was over. The user cancelled the first payment with the other device alone | [`4dae5ee7`](https://stellar.expert/explorer/testnet/tx/4dae5ee79fd6d0d9895aed1ef564a009e34213ed2fcbea195f7b9fd21bca5f03) |
| 19:42:22 | The thief sent it. **Refused**, `NotQueued` | [`0726ad46`](https://stellar.expert/explorer/testnet/tx/0726ad46734508104fe9e80f44a36d8666207d9ee161665ca90669aadf9e08f2) |
| 19:42:27 | The user cancelled everything that still waited, with one call and two devices | [`74b88bec`](https://stellar.expert/explorer/testnet/tx/74b88becdbb0b5d917de5f3d00fb1eeec3412366b54d3f6b204623378177d237) |
| 19:42:32 | The thief sent the second payment. **Refused**, `NotQueued` | [`5276890e`](https://stellar.expert/explorer/testnet/tx/5276890e3172176084e0966280bb880051d68f573e5b449877e98379d2ffa8d2) |

`npm run evidence:cancel` repeats all of it. The policy before it asked for both devices to cancel. [That run](#earlier-registries) and an [earlier one](https://stellar.expert/explorer/testnet/tx/19d1875b903dceee6b97774b2aaabc33aae2ea0016b39e7d178b73e5b64ed9a1), both on 26 December, ended the same way.

The live site did the same with a visitor's keys on 26 December. In [this vault](https://stellar.expert/explorer/testnet/contract/CDRZ7PH5K2WQG3IFT7TKRWU7C24ZDETMTAEWZT5FWZTQFFJQULLPU6GN), a test key in Varial's place announced [one payment](https://stellar.expert/explorer/testnet/tx/70e54af208b5ba9e32446d01eb1407ab50bf8c56a6e52b11b9bc8364cb4c2410) and [another](https://stellar.expert/explorer/testnet/tx/cb6fe3fd739d47b45ff3723b9770813ba9f3607a67d9c47ead2c649bcb12c31d). A browser's test authenticator held the passkey. Then both devices cancelled [the first](https://stellar.expert/explorer/testnet/tx/b42353de1cb9c438f8e8741f28f8d9d685b58f8be7b28744ff652ecd7f837ea9) and [everything left](https://stellar.expert/explorer/testnet/tx/ab32d166093ba06d19a1d537b01d76c43f63c0cef0fd7fb8ab1a1aef65e0d0a3) through the separate approval page.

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

## Other wallets' accounts

On 31 December 2026 we tried the policy on testnet with the account contracts of three published wallets. We did this ourselves. The wallets' teams took no part.

| Account | 10 XLM, one device | 500 XLM, one device | 500 XLM, two devices |
|---|---|---|---|
| Smart Account Kit's demo wallet, [`CDCL2C52…`](https://stellar.expert/explorer/testnet/contract/CDCL2C52MIGPO57KZCYYFBKHSZIAYF5A5GCDXANN6EXGI3B4IB2IXY5R) | [`994772dd`](https://stellar.expert/explorer/testnet/tx/994772dda721d5ee0b6869c220084607f4bece8a72ad0e540c9cd93efeabdc16) | Refused | [`5ff13e5c`](https://stellar.expert/explorer/testnet/tx/5ff13e5c95619e27029f97ea158640b94196f8cdde4a5810d81530e4cc52bd48) |
| Woxie's account contract, [`CADAQDAE…`](https://stellar.expert/explorer/testnet/contract/CADAQDAE2Z6L6PDZ7FI4YFH4BRN5KH2QNOZ5KBYULCBIZZOKTAEW4RVC) | [`fc802146`](https://stellar.expert/explorer/testnet/tx/fc802146ab2b0733beea9744dbed5054dba06273097dbb4ddabd2685085a0389) | Refused | [`9fc93385`](https://stellar.expert/explorer/testnet/tx/9fc933858f6dd04cfc274036214e0d20e4be3914106cb420ea83851d151265c3) |
| Veil v2's account contract, [`CCIWU6NB…`](https://stellar.expert/explorer/testnet/contract/CCIWU6NBDIPYJE25YQ3K7I62VHCZIK5K5LX5KZUHEGPPL2LBEDHXIIIZ) | [`c3e5bfd7`](https://stellar.expert/explorer/testnet/tx/c3e5bfd7746528ce20519227b37a304992954a1c6b5013c6938fd818058c7606) | Refused | [`a513bd6d`](https://stellar.expert/explorer/testnet/tx/a513bd6d9216a2610c931414c5ce48c6c3260a632b66468ded47c3037f666221) |

- **Smart Account Kit's demo wallet** ran with [our patch](../examples/smart-account-kit-demo), in its own screens. [`05b77206`](https://stellar.expert/explorer/testnet/tx/05b77206164401789780c90afbc0096b6a2e9854773ad347bcb46a4f93e361c0) added the policy. The browser's test authenticator held both passkeys.
- **Woxie** runs the code `6188aa4e33622ed8cba80c090129da93c01446be2a9eaf8fa79eeda035afc860`, and **Veil v2** the code `35c073bdf645ce73089e92804085ae2ed3e2a79f215bf20a9c98a4a1118c91e5`. For these two we ran [subscribe.mjs](../examples/subscribe/subscribe.mjs) and changed only the number of the account's code. So the accounts are new ones with their contract, not made in their apps.
- A refused payment has no transaction: the network's simulation refuses it before anything is sent.

**More than 75 public repositories** name the account contract that Smart Account Kit recommends. We counted them on 31 December 2026 with GitHub's code search, by the full number of the contract's code: `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`. A repository that names it does not have to use it, and none of this says that anyone there uses Fusebell.

## Cost

This proof took three transactions: 0.0009 XLM to seal it, 0.0696 to claim and 0.0334 to settle, together 0.10 XLM. The bot sent the first two. Anyone may send the last one, and here another account did. The bot got its deposit back and 50 XLM as the bounty.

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

## Past hijacks

The site's project scan compares the version ranges in a lock file with [36 past releases](../apps/demo/data/past-hijacks.json): the 20 above and the 18 [of 8 September 2025](https://www.aikido.dev/blog/npm-debug-and-chalk-packages-compromised), with chalk and debug in both. The dates are npm's own, and npm has removed them all. The signatures of the other 16 were not tried, because npm deletes a signature together with its release.

On 26 December 2026 we ran `fusebell gate` on the lock file of a mobile wallet that we built before Fusebell. It answered `OK  918 dependencies checked`. The scan then named debug, error-ex, is-arrayish and simple-swizzle: each was locked at the release right before the hijacked one, and the ranges accept that one too.

### Projects of other teams

On 27 December 2026 we ran `fusebell gate`, CLI 1.2.0, on the lock files of three projects, with their teams' permission.

| Project | Dependencies | Result |
|---|---|---|
| [Stormchest](https://github.com/fatmanur38/stormchest) at commit [`a019040b38`](https://github.com/fatmanur38/stormchest/tree/a019040b38), also an entry in this hackathon | 121 | Stopped on `@fontsource-variable/mona-sans` 6.0.0, 43 hours old |
| [Offgate](https://github.com/hyrlhc/offgate) at commit [`c5cf022c84`](https://github.com/hyrlhc/offgate/tree/c5cf022c84), not part of this hackathon | 611 in two lock files, 42 and 569 | OK |
| A third project, also an entry in this hackathon, unnamed at its team's request | 160 | OK |

Nothing says that the font package is harmful. The gate waits 72 hours with every new release, so the same lock file passes later.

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

## Young releases in Stellar projects

How often does a project take in an npm release before it is 72 hours old, the age that `fusebell gate` asks for?

- **Repositories.** Public ones on GitHub with the topic `stellar` or `soroban`, or of the `stellar` organisation, with at least 5 stars, no forks and none archived: 439. We left out 9 that mention a hackathon or a similar competition, 265 without a `package-lock.json`, and 51 whose lock file has no Stellar SDK package. 114 remain.
- **Updates.** Every change of an existing lock file on the default branch in one year, if it brought in at least one release that was new to the repository: 1,668 updates in 92 repositories.
- **Result.** 504 of the 1,668 updates, or 30%, brought in a release younger than 72 hours. It happened at least once in 79 of the 92 repositories. Counted by release, it is 3,525 of 49,609, or 7%.
- **What it means.** These releases are not known to be bad, and npm still lists all of them. The number says how often a hijacked release would have met no waiting time.

The age is the time from npm's publication to the date of the commit. A change may reach the default branch later than that. Lock files in the format before npm 7 are not counted.

We added the condition about the SDK after a first run, because astronomy projects use the topic `stellar` too. Without it, the share was 30% as well.

Measured on 27 December 2026 (UTC). Repeat it with `npm run build && node scripts/measure/lock-files.mjs`. It checks out no file and downloads no package, and [the result](measurements/lock-files.json) names no repository.

## Projects that use the Stellar SDK

How many projects with smart accounts or passkeys install the package that we registered?

- **Projects.** GitHub's code search for `smart-account-kit` and `passkey-kit` in package.json, and `stellar-accounts` in Cargo.toml, up to 300 results each. 299 public repositories, no forks and none archived. We could read packages from the lock files of 277, up to four files per repository.
- **Result.** 264 of 277, or 95%, install `@stellar/stellar-sdk`. Without the entries of the Full Orbit hackathon it is 212 of 224, also 95%.
- **What it means.** It says how many could follow our record. It does not say that they use Fusebell, or that each account contract fits the policy. A few of these projects are not built on Stellar.

Measured on 31 December 2026.
