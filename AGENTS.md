# Fusebell

Proves unauthorised npm releases on Stellar testnet and makes subscribed smart accounts ask for a second device. Code, comments, commits and docs are in English.

## How to run

Node 22.12 or later. No environment variable, no key and no Docker.

```sh
npm ci && npm run judge
```

It repeats the attack on testnet with new accounts in about two minutes and prints PASS or FAIL for each check.

## Layout

- `contracts/registry`: rules, bounties, proofs, incidents (soroban-sdk 30)
- `contracts/policy`, `vault`, `verifier-*`: OpenZeppelin account parts. They stay on soroban-sdk 28 because `stellar-accounts` 0.8.0 needs it.
- `contracts/wasm`: committed builds with `SHA256SUMS`. Scripts deploy these files.
- `packages/core`: npm, Sigstore and vault signing helpers (TypeScript, also runs in browsers). For wallets: `account.ts` (subscribe, replace a device, state, preview), `rules.ts`, `allowances.ts`, `events.ts`, `refusal.ts`. For the gate: `gate.ts`, `lockfile.ts` (npm, pnpm, Yarn), `yaml.ts`.
- `packages/cli`: the `fusebell` command. `npm run build` bundles core, watcher and the Stellar SDK into its `lib/`, so that it installs without dependencies. The same build makes `lib/library`, which wallets import as `fusebell/core` with their own Stellar SDK. Its source imports `#core`, `#watcher` and `#stellar`.
- `packages/watcher`: finds and proves unauthorised releases, used by the CLI and the hosted watchers
- `apps/demo`, `apps/approve`: the site and the page that holds the passkey. They must stay on different domains.
- `apps/demo/src/locales`: the site in Turkish and Spanish. The English text in the code is the key, and a missing translation does not compile. A test finds English texts that are left.
- `apps/approve/src/language.ts`: the same for the approval page. It follows the browser's language and remembers a choice.
- `apps/approve`: decodes every request itself and has no runtime dependency. `ledger.ts` asks testnet's RPC for the account's rule, the only address its content security policy allows.
- `examples/subscribe`: subscribes an existing smart account on testnet with `subscribe` from core. CI runs it.
- `examples/smart-account-kit`: the same for a wallet made with Smart Account Kit, in a browser. `e2e/smart-account-kit.spec.js` runs it.
- `action.yml`: the gate as a GitHub Action. It names one exact CLI version, and CI runs the published one.
- `scripts/judge.mjs`: always prints its 15 rows, those it cannot reach as SKIP (`scripts/lib/rows.mjs`).
- `scripts/measure`: the numbers in the README. They read npm metadata only, and `lock-files.mjs` also public Git history.
- `apps/cron`: Cloudflare Worker that wakes the watchers, at once when npm's list of changes names a watched package
- `deployment.json`, `docs/evidence.json`: addresses and transactions of the main deployment. Scripts write them, the sites read them.

## Commands

| Task | Command |
|---|---|
| Install | `npm ci` |
| All tests | `npm test` |
| TypeScript tests | `npm run test:ts` |
| Contract tests | `npm run test:contracts` |
| Browser tests | `npm run test:e2e`. Set `BROWSER_PATH` to use an installed Chromium browser. |
| The attack and the README's results on testnet | `npm run judge` |
| The library for wallets on testnet, two minutes | `npm run test:library` |
| Compare the documents with the data files | `npm run docs:check`, also in CI |
| Format and lint | `npm run lint` |
| New registries only, after a change of the registry | `npm run deploy -- --registries`, then `docs/DEPLOY.md` |
| New registries and policy, same vault and verifiers | `npm run deploy -- --contracts` |
| Rebuild wasm | `stellar contract build --out-dir contracts/wasm`, then `shasum -a 256 *.wasm > SHA256SUMS` in that folder. Needs Stellar CLI 30.1.0 or later. |

## Rules

- Never download a malicious package version. Read npm metadata only.
- Testnet only. No secret key in the repository, logs or browser bundle.
- `README.md` describes the finished product. Do not change it to match unfinished code.
- After a contract change, rebuild and commit the wasm with its checksums.
- `fusebell check` output and exit codes are public. Keep them compatible with 0.0.1.
- Scripts in this repository run the CLI with `node packages/cli/bin/fusebell.js`, not `npx`.
- Never publish `fusebell` from an agent. Versions 0.0.1, 1.0.0, 1.0.1, 1.0.2, 1.0.3, 1.0.4, 1.1.0, 1.2.0 and 1.3.0 are on npm. Each new version needs the team's approval on Stellar first, see `docs/DEPLOY.md`. Pushing a `v*` tag starts `publish.yml`, so do not push one either.
- Create RPC servers with `createServer` from core and pass them to contract clients. It rejects answers from an older ledger.
- Measure reaction time from the `time` field of npm's package document.
