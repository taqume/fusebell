<h1 align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg"><img src="docs/media/logo.svg" alt="Fusebell" width="320"></picture></h1>

<p align="center"><strong>Hacked wallet. Refused thief.</strong></p>

<p align="center">
  <a href="https://github.com/taqume/fusebell/actions/workflows/ci.yml"><img src="https://github.com/taqume/fusebell/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://www.npmjs.com/package/fusebell"><img src="https://img.shields.io/npm/v/fusebell?color=0e5a46" alt="npm"></a>
</p>

**Fusebell protects Stellar smart accounts when an npm package behind their wallet is hijacked.** A bot brings npm's own signature on the bad release to a contract on Stellar. From that moment, accounts that follow the package ask for a second device before they pay anyone new. The first bot to prove it earns the bounty.

**It took 32 seconds on a real npm release.** On 26 December 2026 we published a version of our own package that nobody had approved. Our watcher [proved it on Stellar](https://stellar.expert/explorer/testnet/tx/3595245c1aee72af41723a0ea3995b9ce353c798b142a8c7a585bc4f2ce83465) 27 seconds after npm listed it, and five seconds later an account that follows the package [refused the thief](https://stellar.expert/explorer/testnet/tx/73accb3a37a5794a53f99b7c366c10db907e3ced5de4fe1cecf51ecf30fe7d25). We played the thief. The release, npm's signature and the transactions are real.

Until a proof arrives, a thief with one device can send new recipients no more than the daily limit. Anything larger waits 24 hours, and a proof in that time cancels it.

**[▶ Try it live](https://fusebell.vercel.app)** (no wallet, no install) · **[Scan your project](https://fusebell.vercel.app/#scan)** · **[2-minute video](https://www.youtube.com/watch?v=bWhfDattfjA)** · **[Contract on testnet](https://stellar.expert/explorer/testnet/contract/CA6DSMFAIXCK5BXUB6OOU5LULWIJNV3R2XXUEIN27D4RO5WEF6C2QTVU)**

[![One stolen key, two accounts: one loses 3,000, the other refuses the thief](docs/media/replay.gif)](https://fusebell.vercel.app/#replay)

## Check it yourself

No wallet, no keys, no install for the first three.

| You have | Do this | You see |
|---|---|---|
| 10 seconds | [Open the replay](https://fusebell.vercel.app/#replay) | One stolen key, two accounts: one loses 3,000, the other refuses |
| 1 minute | [Change one character of npm's signature](https://fusebell.vercel.app/#proof) | The contract on Stellar refuses it |
| 1 minute | [Drop in your own lock file](https://fusebell.vercel.app/#scan), or try ours | Which of your dependencies are too young to trust. The file stays in your browser |
| 2 minutes | `npm run judge` ([how to run](#how-to-run)) | The whole attack on testnet with fresh accounts: 15 checks, each with an explorer link |

## Common questions

| Question | Answer | Confirm it |
|---|---|---|
| Can the proof be faked? | 8,064 of 8,064 altered signatures were refused. So was a record that npm itself calls valid, because the wrong repository had built the release | [Refused record](https://stellar.expert/explorer/testnet/tx/96c8f82a1a3414b2fcf693f4a42dbfc4e06ade593091dee64bac6d9e0f7f165a) · [Test](contracts/registry/src/tests/signatures.rs) |
| Can the owner still pay during an incident? | Yes. While the account was locked, the rent went out with one device | [Rent](https://stellar.expert/explorer/testnet/tx/0d439770f748f78f513fb20aa18d65984c1ca805d1ef2f957de7b7ae2f760092) |
| What is new about it? | The contract checks npm's own signature and reads which GitHub repository built a release. The account reads the result during the payment, so nobody has to push a lock to it | [Design](docs/DESIGN.md) |
| Can others build on it? | An existing OpenZeppelin smart account subscribes with [one call](#add-it-to-your-wallet) from `fusebell/core`, which first tries the new device. CI rebuilds every contract, byte for byte | [subscribe.mjs](examples/subscribe/subscribe.mjs) |

## The problem

A wallet is built from hundreds of npm packages. Steal one publishing account, and everyone who updates can end up running the thief's code.

**What is at stake:** in December 2025, a fake update of the [Trust Wallet browser extension](https://trustwallet.com/blog/announcements/trust-wallet-browser-extension-v268-incident-community-update) took about $8.5M from its users. It came through the extension store, with a key that Trust Wallet links to the npm worm of November.

| When | What happened | With Fusebell |
|---|---|---|
| May 2026 | [TanStack's own build pipeline](https://tanstack.com/blog/npm-supply-chain-compromise-postmortem) was hijacked and published 84 malicious versions of 42 packages in six minutes. No npm token was stolen | Two teammates approve each file on Stellar, so files that only the pipeline made are proven |
| Mar 2026 | [axios 1.14.1](https://www.stepsecurity.io/blog/axios-compromised-on-npm-malicious-versions-drop-remote-access-trojan) was hijacked. It was live for almost three hours, and the official Stellar SDK's version range accepted it | Proven if its team registers it. In your project, the 72-hour gate stops it |
| Aug 2025 | The build tool [nx](https://nx.dev/blog/s1ngularity-postmortem) was hijacked for four hours. Its team noticed because the malicious releases lacked npm's publish record, the same gap that Fusebell proves on chain | Proven, even if only you follow it. [We replay it](https://stellar.expert/explorer/testnet/tx/f8a9235f58710b0e3d86e6435cf5c9515b717c8dbf70316df221edaa9fc11c71) |
| Apr 2025 | [xrpl.js](https://www.aikido.dev/blog/xrp-supplychain-attack-official-npm-package-infected-with-crypto-stealing-backdoor), the official SDK of the XRP Ledger, was released with code that steals wallet keys | Proven if its team registers it. In your project, the 72-hour gate stops it |

After the npm attack of September 2025, the Stellar Development Foundation [audited every project](https://stellar.org/blog/developers/npm-supply-chain-attack-response) in its GitHub organisation. We looked at 209 npm packages built on Stellar's SDK with at least 500 downloads a month. The latest release of 155 has no signed publish record, so a release from a stolen account would look like any other ([method](docs/EVIDENCE.md#packages-built-on-stellar)). In 114 open Stellar projects, 30% of the past year's lock file updates brought in a release younger than 72 hours ([method](docs/EVIDENCE.md#young-releases-in-stellar-projects)).

Bots already spot bad releases quickly. [Gatekeeper](https://github.com/lb2002/gatekeeper), for example, reports flagging confirmed malware about a minute after publication. But a warning does not stop a transfer. **Fusebell connects proof to the money.** npm's own signature is checked against what was allowed, and the accounts react by themselves. A valid npm record is not enough either: for a dependency, the contract also checks which GitHub repository built the release.

npm lets a release wait until a maintainer [approves it with 2FA](https://docs.npmjs.com/staged-publishing). That protects the release. Fusebell protects the money when a bad release gets through anyway: with a phished code, through a hijacked build pipeline, or inside a dependency. Our own CLI uses both.

## Who it is for

**Who adds it first:** a team that ships a smart-account wallet on Stellar. It registers its own package and the dependencies it can watch, and each account follows up to eight of them. From then on, the accounts react by themselves. The gate is the easy way in: any developer can run it today, with no account and no setup.

**It works from the first team on.** One team with its own package, its own watcher and its own users is enough. It needs no permission from npm, no other wallet and no author of a dependency to join.

| Who | When they need it | What they run |
|---|---|---|
| A wallet that uses smart accounts | When it wants its users covered | [One call](#add-it-to-your-wallet) that adds a second device and the policy |
| A team that ships a wallet or an SDK | Before its next release | `npx fusebell init`, with two teammates |
| A developer who installs npm packages | Before every install | `npx fusebell gate`, with no account and no setup |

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
4. **Accounts react.** Saved recipients still get paid with one device. New recipients need two. Once the team closes the incident, each account's owner unlocks it with both devices.

The evidence is npm's own signature, checked inside the contract. No vote is needed to verify an incident, no contract has an admin key, and a recorded incident cannot be erased.

## See it on Stellar

**Live run on 26 December 2026 (UTC):** npm listed an unapproved release of our own package at 22:59:43. Our watcher proved it on Stellar at 23:00:10, and an account that follows the package refused a thief at 23:00:15. [32 seconds in all](docs/EVIDENCE.md#our-own-package).

| What happened | Result | Transaction |
|---|---|---|
| Real `@nx/devkit` 21.5.0 signature reported | bot paid, new recipients need two devices | [`f8a9235f`](https://stellar.expert/explorer/testnet/tx/f8a9235f58710b0e3d86e6435cf5c9515b717c8dbf70316df221edaa9fc11c71) |
| Thief's transfer, valid seconds earlier | **refused** | [`a92d5c8c`](https://stellar.expert/explorer/testnet/tx/a92d5c8c3ed78c62a9b558170fee12d136a813f9f56bcb726780f9aa04e19cf5) |
| Same theft on an account without Fusebell | thief gets the money | [`8bfb40b7`](https://stellar.expert/explorer/testnet/tx/8bfb40b7d19325d865a7fa014c4352c5f967eb4d51feceb323389dc782ebd705) |
| Rent to a saved recipient during the lock | paid | [`0d439770`](https://stellar.expert/explorer/testnet/tx/0d439770f748f78f513fb20aa18d65984c1ca805d1ef2f957de7b7ae2f760092) |
| False claim against a healthy package | cancelled, half of the deposit went to the refuter and half into the bounty | [`3e3b0ba1`](https://stellar.expert/explorer/testnet/tx/3e3b0ba1bbe30ca9ddd43154d45846186fdcc4c5cdf4d78c63764d8b3004c917) |
| Our own npm package released without approval | caught by our watcher in 27 s, a thief refused on [an account that follows it](docs/EVIDENCE.md#our-own-package) | [`3595245c`](https://stellar.expert/explorer/testnet/tx/3595245c1aee72af41723a0ea3995b9ce353c798b142a8c7a585bc4f2ce83465) |
| A dependency released from another repository, with a record [npm calls valid](docs/EVIDENCE.md#a-release-from-another-repository) | the contract [refused the record](https://stellar.expert/explorer/testnet/tx/96c8f82a1a3414b2fcf693f4a42dbfc4e06ade593091dee64bac6d9e0f7f165a), bot paid | [`0766f5df`](https://stellar.expert/explorer/testnet/tx/0766f5df76f704b352f06f9fb29fb487e00ebe71a3749ebb5388d5ed0ee4826a) |

| Contract | Testnet address |
|---|---|
| Registry | [`CA6DSMFAIXCK5BXUB6OOU5LULWIJNV3R2XXUEIN27D4RO5WEF6C2QTVU`](https://stellar.expert/explorer/testnet/contract/CA6DSMFAIXCK5BXUB6OOU5LULWIJNV3R2XXUEIN27D4RO5WEF6C2QTVU) |
| Account policy | [`CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX`](https://stellar.expert/explorer/testnet/contract/CCXZMRZNEOGCI75AUNRUTOSZP4NRYK4LICYFMKGWA4SKMGHODOMAEQCX) |
| Demo vault | [`CANIORC6D2EBTEHGBEUHFPN3CECO3U4XZDRXXHPTFIUCAVEULSHPCPV7`](https://stellar.expert/explorer/testnet/contract/CANIORC6D2EBTEHGBEUHFPN3CECO3U4XZDRXXHPTFIUCAVEULSHPCPV7) |

npm removed the malicious `@nx/devkit` within hours. We use only its public signature, never its code.

## What is real

| Part | State |
|---|---|
| Contracts and transactions | Live on Stellar testnet. An audit comes before mainnet |
| npm's signatures | Real, from npm's public registry |
| Our own unapproved release | Real: published on npm and caught by the hosted watcher |
| The nx incident | A replay with npm's real signature from August 2025 |
| The theft on the site | A recorded testnet run. "Run it fresh on testnet" makes a new one |
| The user, the thief, the bots and the team's three keys | Ours, with test accounts |
| Money | Test XLM |
| This repository | Started on 23 December 2026 (UTC), within the submission period |

## How to run

**In the browser**

1. **Play the thief.** Two accounts, the same stolen key, one press for each step. Every step links to its transaction. After a fresh run, try to steal with that run's own key, any amount to any address.
2. **Break the proof.** Change one character of npm's signature. The contract refuses it.
3. **Scan your project.** Drop your lock file, or try ours. It stays in your browser and meets the same rules as `fusebell gate`. It also names past hijacks that your version ranges accept.
4. **Check a package.** See who can publish it, and how often our rule would have raised a false alarm.
5. **Build your own vault.** A trial key or Varial, a passkey, and a backup if you like. Hack the package it follows, watch one device being refused, and unlock it with both. It works on a phone and needs no wallet.

The site and its approval page speak English, Turkish and Spanish.

**In your terminal**

```sh
git clone https://github.com/taqume/fusebell
cd fusebell && npm ci && npm run judge
```

It needs Node 22.12 or later, takes about 2 minutes and prints all 15 checks as PASS, FAIL or SKIP, with an explorer link or the reason. Fourteen run afresh. One looks up the release of our own package, which is on the ledger already. Only npm can sign as npm, so the release gate's check (14) uses a test key in its place. Waiting times are shortened, the rules are the same. No Docker, Rust, keys or environment variables.

To run the site on your own computer, start it and open `http://localhost:5173`:

```sh
npm run build && npm run dev -w apps/demo
```

To build a vault there, start the approval page in a second terminal too: `npm run dev -w apps/approve`.

**In your own project**

```sh
npx fusebell gate
```

It reads the lock files of npm, pnpm and Yarn, and stops on:

- releases younger than 72 hours,
- files that npm does not list,
- releases that their registered team did not approve on Stellar, or that your project's own record there proved to be unauthorised,
- every version of a registered package while its team has an incident open.

A lock file it cannot read stops it too. It names what it could not compare, such as the checksums of Yarn 2 and later, which cover Yarn's own archives. A version that its team approved in time does not have to wait the 72 hours, once the team's own registration is 30 days old.

The same check in GitHub Actions, before your packages are installed:

```yaml
- uses: actions/checkout@v6
- uses: taqume/fusebell@f4bb0b72f90cd7834484b2501b96d27308ff572c # CLI 1.2.0
```

## Why Stellar

- **Proof on chain.** Stellar verifies npm's P-256 signatures natively. One proof costs about 0.05 XLM.
- **Accounts with rules.** The lock is a policy on a standard [OpenZeppelin smart account](https://docs.openzeppelin.com/stellar-contracts), not a new wallet.
- **Works with today's keys.** An existing Stellar key, signed in Varial (formerly Freighter), can be the vault's first signer. A passkey on a separate approval page is the second.
- **Built with what Stellar shipped in 2026.** [OpenZeppelin Contracts v0.8](https://github.com/OpenZeppelin/stellar-contracts) for the accounts, [Smart Account Kit 0.11](#add-it-to-your-wallet) for wallets that subscribe, Varial for the first device. The registry is built with the SDK of Protocol 30.
- **No server in the middle.** The account reads the incident counter during the payment itself. Nobody has to push a lock to it. The Stellar Development Foundation [asks for](https://stellar.org/blog/ecosystem/stellar-defi-security-standards-and-best-practices) "technical safeguards that don't depend on a person being on call". Once an incident is recorded, the lock works that way.

## Why not ask for two devices every time?

Because everyday payments should stay easy. One device can send a small amount to someone new at once, and a larger one after 24 hours. That is safe only while the wallet's code is clean, and no owner can watch every npm release. Fusebell takes that comfort away as soon as a release of a package that the account follows is claimed or reported as unauthorised. A refuted claim gives it back at once. After an incident, the team closes it and the owner unlocks the account with both devices.

An owner who wants more caution sets `dailyLimit: 0n`. Then one device can pay someone new only after a 24-hour wait, and a proof in that time cancels the payment.

In the replay, we raised the limit to 4,000 so that only the proof can stop the thief. With the 100 XLM of [our example](#add-it-to-your-wallet), a transfer of 3,000 would wait 24 hours even before any proof.

## How it compares

| What you can use today | What it does well | What is left open |
|---|---|---|
| npm's 2FA and staged publishing | Keeps many bad releases from going out | Once one is out, no account knows about it |
| Scanners and alerts | Find malware within minutes | A warning does not stop a transfer |
| A spending limit | Caps the loss | It treats a day with hijacked code like any other day |
| Two devices for every payment | Stops a thief with one device | Costs the owner that effort every day |
| **Fusebell** | Turns npm's signature into a proof, and accounts react during the payment | Works for smart accounts that carry its policy |

They fit together. Our own CLI uses npm's 2FA and staged publishing as well.

## What stops the thief

| Attack | Defence |
|---|---|
| Thief moves before the report | A daily limit that counts the last 24 hours at every moment. Larger transfers wait 24 hours, and a report in that time cancels them |
| Thief announces a large transfer and waits | The owner sees it waiting and [cancels it](docs/EVIDENCE.md#a-cancelled-payment). One device is enough, so it also works after the other one was stolen. What nobody sends within three days of its time expires |
| Thief publishes a dependency from a repository of their own | npm gives that release a valid record too. The contract accepts only the record of the package's own repository, known by a number that nobody else can get |
| Thief hits a dependency | An open claim asks for the second device at once, while anyone can still disprove the claim |
| Team is tricked into approving a bad file | The approval tool rebuilds the release and shows what changed. Any guard, one of up to five people the team names, can press the panic button |
| Your own build pipeline is hijacked | Two teammates approve the exact file on Stellar, so a release that only the pipeline made is an incident |
| A dependency's own build pipeline is hijacked | A guard makes every account that follows the package ask for the second device, with one call. Saved recipients are still paid, and no build record lifts that lock. It takes a guard because the release really came from the package's own repository, so its record is valid and cancels a claim. [We played it](docs/EVIDENCE.md#a-hijacked-build-pipeline): the thief was refused, [`af40b6eb`](https://stellar.expert/explorer/testnet/tx/af40b6eb643808f8139a90d8176cb6ccc72a5354319895cc57285c4fd4577853), and the rent was paid |
| A fresh dependency is poisoned | The release gate refuses dependencies younger than 72 hours, and registered packages with an open incident |
| The wallet screen lies about a payment | The approval page runs on its own domain, has no runtime dependencies, and decodes the payment itself. It asks Stellar which devices the account has, and refuses a request that stays valid for more than an hour |
| A new passkey belongs to another site, so it could never sign | `subscribe` lets a new device sign a test and asks the network, before the account depends on it |
| Someone copies a bot's report | Reports are sealed first, then opened. A copy earns nothing |
| Someone files a false claim | The build record of the package's repository cancels it. Whoever brings it gets half of the deposit, the other half joins the bounty, so a false claim always costs something |
| The team hides an incident | A recorded incident cannot be erased. Timestamps expose an approval made too late |

**What it covers:** Fusebell proves that a release was **not authorised**. It protects assets held in smart accounts that carry its policy. [Threat model](docs/THREAT_MODEL.md)

## Tested

- **2,016 of 2,016** real npm signatures pass. **8,064 of 8,064** altered copies are refused.
- **1,066** past releases of 71 popular packages measured. The dependency rule is offered for 27 of them, because at least 90% of their releases have a publish record. There it would have raised a false alarm on 0.7% of releases. For the others, the gate's 72 hours apply. A false alarm never freezes money: saved recipients work as usual, new ones need the second device.
- In the build records of **823** releases of those 27 packages, every signature is right and no repository's number ever changed, although three were renamed.
- npm's real signatures on **20 malicious releases from known attacks**, including chalk, debug, axios, xrpl and @ensdomains/ensjs, all verify in the contract ([test](contracts/registry/src/tests/signatures.rs)).
- We ran the gate on a mobile wallet we built before Fusebell. All **918** dependencies passed. Four of them (debug, error-ex, is-arrayish, simple-swizzle) were locked one release before the versions hijacked on 8 September 2025, and the project's ranges accept those versions.
- With their teams' permission, we ran the gate on [three projects of other teams](docs/EVIDENCE.md#projects-of-other-teams). It checked 892 dependencies and stopped on one: a font package that was 43 hours old. Nothing says that it is harmful, the gate simply waits 72 hours.
- Someone outside the team, invited by us, built a vault on the live site with their own Varial (formerly Freighter) key and passkey, and [paid with both](https://stellar.expert/explorer/testnet/tx/99f2a48b382ef52681c01f40d7b66bb91fe11b46e7e5de2356f8a1b5abe6d203).
- **Our own CLI is protected by Fusebell.** Since 1.1.0, every release needs [two approvals on Stellar](https://stellar.expert/explorer/testnet/tx/5de08b24ad202c459884e0768efd03153e78cfe39518ff2aaa0e28deae5eb05e) before npm lists it.
- **114 contract tests**, most of them attacks, plus 198 TypeScript tests and 61 end-to-end tests. CI runs them on every push.
- One of them plays random sequences of reports, claims, payouts and withdrawals. After every step, the registry holds exactly the bounties, deposits and waiting rewards it owes.
- CI rebuilds every contract from source and gets the [committed files](contracts/wasm/SHA256SUMS), byte for byte. The contracts on testnet run these.

`npm test` runs everything. It needs Rust and a browser for the tests, `npx playwright install chromium`. [How we measured](docs/EVIDENCE.md)

## Add it to your wallet

**Your team.** You and two teammates each create a testnet key with the [Stellar CLI](https://developers.stellar.org/docs/tools/cli). `stellar keys address me` prints its address.

```sh
stellar keys generate me --network testnet --fund
export FUSEBELL_IDENTITY=me

npx fusebell init                      # choose packages, enter your teammates' addresses
npx fusebell sign <file>               # a teammate signs the file that each team step writes
npx fusebell fund 100                  # 100 XLM for the bounty, says if the team's account lacks any
npx fusebell watch                     # your own watcher
npx fusebell status                    # incidents, bounties, watchers. Exits with 1 during an incident
npx fusebell gate                      # release check for CI
npx fusebell stage                     # is the version that waits on npm the file you approved?
```

For a package of your own, `init` writes a small file for you to publish once: the version `0.0.0-guard.<your team's address>`. npm's signature on it ties the package to your team. A new team account starts with 50 XLM, so send it the bounty before you `fund`. [All commands](packages/cli/README.md)

**Your users' accounts.** `npm i fusebell @stellar/stellar-sdk` brings the library `fusebell/core`, with types. An existing OpenZeppelin smart account subscribes with one call:

```js
import { deployment, subscribe } from "fusebell/core";

await subscribe({ server, networkPassphrase, account, source, send }, {
  deployment,                                              // our contracts on testnet
  signers: [device],
  newSigner: passkey,                                      // tried first, then added
  settings: {
    registry: deployment.registry,
    token: deployment.token,
    packages: [{ name: "your-wallet", owner: team }],
    recipients: [landlord],                                // always paid with one device
    dailyLimit: 100_0000000n,                              // 100 XLM in 24 hours to anyone new
    queueDelay: 86_400,                                    // more than that waits 24 hours
  },
  review: askOwner,                                        // shows older ways around both devices
});
```

[subscribe.mjs](examples/subscribe/subscribe.mjs) is the whole program. `npm run example:subscribe` runs it on testnet, and so does CI on every push. `subscribe` does four things in this order:

1. It lets the new device sign a test and asks the network whether that signature counts. A passkey works for one site only, so a wrong one is refused before anything changes.
2. It adds the device.
3. It finds older rules that could pay with a single key, and allowances that need none. Once the owner agrees, both devices close them. It stops at a rule it cannot judge.
4. It adds the policy. After that, a new rule needs both devices too.

If it is interrupted, call it again: it does only what is missing. For passkeys of your own site, `npx fusebell verifier <host>` creates the contract that checks them. The library also has what a wallet's screens need:

| Function | What your user sees |
|---|---|
| `readAccount` | Is the account locked, by which package, and what may one device still send today |
| `previewPayment` | How many devices a payment needs, before anyone signs |
| `explainRefusal` | Why a contract refused, in a sentence |
| `replaceSigner` | A lost device exchanged, the new one tried first |

**Add a third signer as a backup** and keep it in a safe place. The policy asks for any two, so if a device is lost, the other two replace it, also during an incident. Replace a stolen device before you unlock the account, because payments it signed in advance would count again ([tested](contracts/policy/src/tests.rs)).

**A wallet made with [Smart Account Kit](https://github.com/stellar/smart-account-kit)** subscribes with the kit's own calls and the same settings:

```js
const phone = await kit.signers.addPasskey(0, "Your wallet", "Second device");
await kit.signAndSubmitAdmin(phone.transaction);

const subscribe = await kit.policies.add(0, policy, settingsScVal(settings));
await kit.multiSigners.adminOperation(subscribe, bothPasskeys, { resolveContextRuleIds: () => [0] });
```

[main.js](examples/smart-account-kit/main.js) is the whole program. `npm run example:kit` opens it in your browser, and CI runs it with test passkeys.

- **Cost:** a refundable bounty the team chooses. Each incident pays a fixed amount out of it. The bounty is the team's own money, and every incident stays on record, whoever collects it.
- **Open to other contracts:** a vault or lending pool can read the same incident counter with one call, `state(package, owner)`. We wrote the interface as a [draft SEP](docs/SEP.md), now [open for discussion](https://github.com/orgs/stellar/discussions/2100) in Stellar's forum.

## Repository

```
contracts/   registry, account policy, vault, passkey verifier (Rust, Soroban)
packages/    core library, CLI, watcher
apps/        live demo, separate approval page
examples/    subscribe an account or a Smart Account Kit wallet, demo package
scripts/     judge run, deploy, measurements
docs/        design, threat model, evidence, draft SEP
```

[Design](docs/DESIGN.md) · [Deploy your own](docs/DEPLOY.md) · [All transactions](docs/EVIDENCE.md) · [Report a vulnerability](SECURITY.md)

## Built with

[OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) for the accounts, [npm registry signatures](https://docs.npmjs.com/about-registry-signatures) and [Sigstore](https://www.sigstore.dev) for the evidence. The registry, the account policy, the watcher and the command line tool are written for Fusebell. [Related work](docs/DESIGN.md#related-work)

[MIT licence](LICENSE)
