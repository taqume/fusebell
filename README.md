<h1 align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg"><img src="docs/media/logo.svg" alt="Fusebell" width="320"></picture></h1>

<p align="center"><strong>Put a bounty on your own compromise.</strong></p>

<p align="center">
  <a href="https://github.com/taqume/fusebell/actions/workflows/ci.yml"><img src="https://github.com/taqume/fusebell/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://www.npmjs.com/package/fusebell"><img src="https://img.shields.io/npm/v/fusebell?color=0e5a46" alt="npm"></a>
</p>

When a crypto wallet's code is hijacked, the first bot to prove it on Stellar earns the bounty. From that proof on, the wallet's accounts ask for a second device before paying anyone new.

Until that proof arrives, a thief with one device can send new recipients no more than the daily limit. Anything larger waits 24 hours, and a proof in that time cancels it.

**[▶ Try it live](https://fusebell.vercel.app)** (no wallet, no install) · **[2-minute video](https://www.youtube.com/watch?v=sqEdF6cIg0I)** · **[Contract on testnet](https://stellar.expert/explorer/testnet/contract/CDZCVMIAM7AN5E553H4E2HJQ3BZWZSSXR3EN754HPLMD557ODFZ4LVL2)**

[![One stolen key, two accounts: one loses 3,000, the other refuses the thief](docs/media/replay.gif)](https://fusebell.vercel.app/#replay)

`npm run judge` repeats the attack on Stellar testnet with fresh accounts. [How to run it](#how-to-run).

## The problem

A wallet is built from hundreds of npm packages. Steal one publishing account, and everyone who updates can end up running the thief's code.

| When | What happened |
|---|---|
| May 2026 | [TanStack's own build pipeline](https://tanstack.com/blog/npm-supply-chain-compromise-postmortem) was hijacked and published 84 malicious versions of 42 packages in six minutes. No npm token was stolen |
| Mar 2026 | [axios 1.14.1](https://www.stepsecurity.io/blog/axios-compromised-on-npm-malicious-versions-drop-remote-access-trojan) was hijacked. It was live for almost three hours, and the official Stellar SDK's version range accepted it |
| Dec 2025 | A fake update of the [Trust Wallet browser extension](https://trustwallet.com/blog/announcements/trust-wallet-browser-extension-v268-incident-community-update) took about $8.5M from its users. The thieves had its store key, which Trust Wallet links to the npm worm of November |
| Aug 2025 | The build tool [nx](https://nx.dev/blog/s1ngularity-postmortem) was hijacked for four hours. Its team noticed because the malicious releases lacked npm's publish record, the same gap that Fusebell proves on chain |

After the npm attack of September 2025, the Stellar Development Foundation [audited every project](https://stellar.org/blog/developers/npm-supply-chain-attack-response) in its GitHub organisation. We looked at 209 npm packages built on Stellar's SDK with at least 500 downloads a month. The latest release of 155 has no signed publish record, so a release from a stolen account would look like any other ([method](docs/EVIDENCE.md#packages-built-on-stellar)).

Bots already spot bad releases quickly. [Gatekeeper](https://github.com/lb2002/gatekeeper), for example, reports flagging confirmed malware about a minute after publication. But a warning does not stop a transfer. **Fusebell connects proof to the money.** npm's own signature is checked against what was allowed, and the accounts react by themselves. A valid npm record is not enough either: for a dependency, the contract also checks which GitHub repository built the release.

npm lets a release wait until a maintainer [approves it with 2FA](https://docs.npmjs.com/staged-publishing). That protects the release. Fusebell protects the money when a bad release gets through anyway: with a phished code, through a hijacked build pipeline, or inside a dependency. Our own CLI uses both.

## Who it is for

| Who | When they need it | What they run |
|---|---|---|
| A developer who installs npm packages | Before every install | `npx fusebell gate`, with no account and no setup |
| A team that ships a wallet or an SDK | Before its next release | `npx fusebell init`, with two teammates |
| A wallet that uses smart accounts | When it wants its users covered | [Two calls](#add-it-to-your-wallet): a second device and the policy |

## How it works

```mermaid
flowchart LR
  A[Hijacked release] --> B[npm signs it,<br/>as it signs everything]
  B --> C[A bot brings that<br/>signature to Stellar]
  C --> D{Contract checks<br/>signature and rule}
  D --> E[Bot is paid]
  D --> F[Subscribed accounts<br/>ask for a second device]
```

1. **Lock a small bounty.** It stays yours unless there is an incident.
2. **Say what is allowed.**
   - *Your own package:* two of three teammates approve each release on chain, at least 15 minutes before it counts.
   - *A package you depend on:* its own GitHub repository must have built every release. Its author does not need to join. After a claim, anyone has 30 minutes to produce that repository's signed build record.
3. **Watch.** One command starts your own watcher, so protection does not depend on strangers. The bounty invites other bots to race it.
4. **Accounts react.** Saved recipients still get paid with one device. New recipients need two.

The evidence is npm's own signature, checked inside the contract. Nobody votes, no contract has an admin key, and a recorded incident cannot be erased.

## See it on Stellar

**Live run on 25 December 2026 (UTC):** npm listed an unapproved release of our own package at 20:28:43. Our watcher proved it on Stellar at 20:29:09, and an account that follows the package refused a thief at 20:29:14. [31 seconds in all](docs/EVIDENCE.md#our-own-package).

| What happened | Result | Transaction |
|---|---|---|
| Real `@nx/devkit` 21.5.0 signature reported | bot paid, accounts locked | [`055218d3`](https://stellar.expert/explorer/testnet/tx/055218d3197b9e69e0ded0daaa78524c98e908c7d9d3d213bcdd8bb030112b8a) |
| Thief's transfer, valid seconds earlier | **refused** | [`58f73221`](https://stellar.expert/explorer/testnet/tx/58f73221a6e5e3fffec403d1079baf2059b747c4ded5e938f678584a431e2b13) |
| Same theft on an account without Fusebell | thief gets the money | [`0de29b8e`](https://stellar.expert/explorer/testnet/tx/0de29b8e90c67dcb5736191c6e045f76dee010d9dafc93ed88cebb51c111cd66) |
| Rent to a saved recipient during the lock | paid | [`f6ef5147`](https://stellar.expert/explorer/testnet/tx/f6ef51479667bcc139710d18337c67cf40f2155cc337f5f09d66c24210ed79d8) |
| False claim against a healthy package | cancelled, claimant loses the deposit | [`c26c8b2d`](https://stellar.expert/explorer/testnet/tx/c26c8b2dfafa037546f12b01941eed43d958e334f6fb8bb1fa5d0639132361ff) |
| Our own npm package released without approval | caught by our watcher in 26 s, a thief refused on [an account that follows it](docs/EVIDENCE.md#our-own-package) | [`5c797346`](https://stellar.expert/explorer/testnet/tx/5c797346c167e79a56236d09dff85c4e89db7adcb356d867057d6efb6c161519) |
| A dependency released from another repository, with a record [npm calls valid](docs/EVIDENCE.md#a-release-from-another-repository) | the contract [refused the record](https://stellar.expert/explorer/testnet/tx/22f0dd56d61254aa933138ca9bbafa5f5019cdc10dec450e523f245fca24b09f), bot paid | [`f7a355e9`](https://stellar.expert/explorer/testnet/tx/f7a355e9da97accf10bacf9e31361de628c237bddb1d177172e2b415d973785d) |

| Contract | Testnet address |
|---|---|
| Registry | [`CDZCVMIAM7AN5E553H4E2HJQ3BZWZSSXR3EN754HPLMD557ODFZ4LVL2`](https://stellar.expert/explorer/testnet/contract/CDZCVMIAM7AN5E553H4E2HJQ3BZWZSSXR3EN754HPLMD557ODFZ4LVL2) |
| Account policy | [`CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX`](https://stellar.expert/explorer/testnet/contract/CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX) |
| Demo vault | [`CC574DKVTJIEFRXCPNFBTDDOSDHXOPYNF5PVQZWBZZPIP5PQAXQCGZNT`](https://stellar.expert/explorer/testnet/contract/CC574DKVTJIEFRXCPNFBTDDOSDHXOPYNF5PVQZWBZZPIP5PQAXQCGZNT) |

npm removed the malicious `@nx/devkit` within hours. We use only its public signature, never its code.

## What is real

| Part | State |
|---|---|
| Contracts and transactions | Live on Stellar testnet |
| npm's signatures | Real, from npm's public registry |
| Our own unapproved release | Real: published on npm and caught by the hosted watcher |
| The nx incident | A replay with npm's real signature from August 2025 |
| The theft on the site | A recorded testnet run. "Run it fresh on testnet" makes a new one |
| The user, the thief and the bots | Played by us, with test accounts |
| Money | Test XLM |

## How to run

**In the browser**

1. **Play the thief.** Two accounts, the same stolen key, one press for each step. Every step links to its transaction.
2. **Break the proof.** Change one character of npm's signature. The contract refuses it.
3. **Scan your project.** Drop your lock file, or try ours. It stays in your browser and meets the same rules as `fusebell gate`.
4. **Check a package.** See who can publish it, and how often our rule would have raised a false alarm.

The site and its approval page speak English, Turkish and Spanish.

**In your terminal**

```sh
git clone https://github.com/taqume/fusebell
cd fusebell && npm ci && npm run judge
```

It needs Node 22.12 or later, takes about 2 minutes and prints PASS or FAIL for 14 checks, each with an explorer link. Thirteen run afresh. One looks up the release of our own package, which is on the ledger already. Waiting times are shortened, the rules are the same. No Docker, Rust or keys.

**In your own project**

```sh
npx fusebell gate
```

It reads your `package-lock.json` and stops on releases younger than 72 hours, on files npm does not list, and on any release that its registered team did not approve on Stellar. A version that its team approved in time does not have to wait the 72 hours, once the team's own registration is that old. The same check in GitHub Actions, before `npm ci`:

```yaml
- uses: actions/checkout@v6
- uses: taqume/fusebell@v1.1.0
```

## Why Stellar

- **Proof on chain.** Stellar verifies npm's P-256 signatures natively. One proof costs about 0.05 XLM.
- **Accounts with rules.** The lock is a policy on a standard [OpenZeppelin smart account](https://docs.openzeppelin.com/stellar-contracts), not a new wallet.
- **Works with today's keys.** An existing Stellar key, signed in Varial (formerly Freighter), can be the vault's first signer. A passkey on a separate approval page is the second.
- **No server in the middle.** The account reads the incident counter during the payment itself. Nobody has to push a lock to it. The Stellar Development Foundation [asks for](https://stellar.org/blog/ecosystem/stellar-defi-security-standards-and-best-practices) "technical safeguards that don't depend on a person being on call". This is one.

## What stops the thief

| Attack | Defence |
|---|---|
| Thief moves before the report | Daily limit. Larger transfers wait 24 hours, and a report in that time cancels them |
| Thief announces a large transfer and waits | The owner sees it waiting and [cancels it](docs/EVIDENCE.md#a-cancelled-payment) with both devices |
| Thief publishes a dependency from a repository of their own | npm gives that release a valid record too. The contract accepts only the record of the package's own repository, known by a number that nobody else can get |
| Thief hits a dependency | An open claim asks for the second device at once, while anyone can still disprove the claim |
| Team is tricked into approving a bad file | The approval tool rebuilds the release and shows what changed. Any registered guard can press the panic button |
| The package's own build pipeline is hijacked | Two teammates approve the exact file on Stellar, so a release that only the pipeline made is an incident. For a dependency, a registered guard can lock subscribed accounts with one call |
| A fresh dependency is poisoned | The release gate refuses dependencies younger than 72 hours or with an open incident |
| The wallet screen lies about a payment | The approval page runs on its own domain, has no runtime dependencies, and decodes the payment itself |
| Someone copies a bot's report | Reports are sealed first, then opened. A copy earns nothing |
| Someone files a false claim | The build record of the package's repository cancels it. The deposit goes to whoever brings the record |
| The team hides an incident | A recorded incident cannot be erased. A seal or Sigstore's time exposes a late approval |

**What it covers:** Fusebell proves that a release was **not authorised**. It protects assets held in smart accounts that carry its policy. [Threat model](docs/THREAT_MODEL.md)

## Tested

- **2,016 of 2,016** real npm signatures pass. **8,064 of 8,064** altered copies are refused.
- **1,066** past releases of 71 popular packages measured. The dependency rule is offered for 27 of them, where it would have raised a false alarm on 0.7% of releases. A false alarm never freezes money: saved recipients work as usual, new ones need the second device.
- In the build records of **823** releases of those 27 packages, every signature is right and no repository's number ever changed, although three were renamed.
- npm's real signatures on **20 malicious releases from known attacks**, including chalk, debug, axios, xrpl and @ensdomains/ensjs, are all accepted as proof.
- Someone outside the team, invited by us, built a vault on the live site with their own Varial (formerly Freighter) key and passkey, and [paid with both](https://stellar.expert/explorer/testnet/tx/99f2a48b382ef52681c01f40d7b66bb91fe11b46e7e5de2356f8a1b5abe6d203).
- **Our own CLI is protected by Fusebell.** Since 1.1.0, every release needs [two approvals on Stellar](https://stellar.expert/explorer/testnet/tx/76cf80558e579310ce56eeb0745f2d8102ddb26439678a8f471e8d92c6b88e9f) before npm lists it.
- **75 contract tests**, most of them attacks, plus 48 end-to-end tests. CI runs them on every push.
- One of them plays random sequences of reports, claims, payouts and withdrawals. After every step, the registry holds exactly the bounties, deposits and waiting rewards it owes.
- CI rebuilds every contract from source and gets the [committed files](contracts/wasm/SHA256SUMS), byte for byte. The contracts on testnet run these.

`npm test` runs everything. [How we measured](docs/EVIDENCE.md)

## Add it to your wallet

**Your team.** You and two teammates each create a testnet key with the [Stellar CLI](https://developers.stellar.org/docs/tools/cli). `stellar keys address me` prints its address.

```sh
stellar keys generate me --network testnet --fund
export FUSEBELL_IDENTITY=me

npx fusebell init                      # choose packages, enter your teammates' addresses
npx fusebell sign <file>               # a teammate signs the file that each team step writes
npx fusebell fund 100                  # 100 XLM for the bounty, says if the team's account lacks any
npx fusebell watch                     # your own watcher
npx fusebell gate                      # release check for CI
```

**Your users' accounts.** An existing OpenZeppelin smart account subscribes with two calls:

```js
await send([device], addSigner(account, passkey));       // a second device
await send([device, passkey], addPolicy(account, policy, {
  registry, token,
  packages: [{ name: "your-wallet", owner: team }],
  recipients: [landlord],                                // always paid with one device
  dailyLimit: 100_0000000n,                              // 100 XLM a day to anyone new
  queueDelay: 86_400,                                    // more than that waits 24 hours
}));
```

[subscribe.mjs](examples/subscribe/subscribe.mjs) is the whole program. `npm run example:subscribe` runs it on testnet, and so does CI on every push.

**A wallet made with [Smart Account Kit](https://github.com/stellar/smart-account-kit)** subscribes with the kit's own calls and the same settings:

```js
const phone = await kit.signers.addPasskey(0, "Your wallet", "Second device");
await kit.signAndSubmitAdmin(phone.transaction);

const subscribe = await kit.policies.add(0, policy, settingsScVal(settings));
await kit.multiSigners.adminOperation(subscribe, bothPasskeys, { resolveContextRuleIds: () => [0] });
```

[main.js](examples/smart-account-kit/main.js) is the whole program. `npm run example:kit` opens it in your browser, and CI runs it with test passkeys.

- **Cost:** a refundable bounty the team chooses, and one fixed fee per incident.
- **Open to other contracts:** a vault or lending pool can read the same incident counter with one call, `state(package, owner)`. We wrote the interface as a [draft SEP](docs/SEP.md).

## Repository

```
contracts/   registry, account policy, vault, passkey verifier (Rust, Soroban)
packages/    core library, CLI, watcher
apps/        live demo, separate approval page
examples/    subscribe an account or a Smart Account Kit wallet, demo package
scripts/     judge run, deploy, measurements
docs/        design, threat model, evidence, draft SEP
```

[Design](docs/DESIGN.md) · [Deploy your own](docs/DEPLOY.md) · [All transactions](docs/EVIDENCE.md)

## Built with

[OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) for the accounts, [npm registry signatures](https://docs.npmjs.com/about-registry-signatures) and [Sigstore](https://www.sigstore.dev) for the evidence. The registry, the account policy, the watcher and the command line tool are written for Fusebell. [Related work](docs/DESIGN.md#related-work)

[MIT licence](LICENSE)
