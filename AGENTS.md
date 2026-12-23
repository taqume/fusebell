# Fusebell

Proves unauthorised npm releases on Stellar testnet and makes subscribed smart accounts ask for a second device. Code, comments, commits and docs are in English.

## Layout

- `contracts/registry`: rules, bounties, proofs, incidents (soroban-sdk 30)
- `contracts/policy`, `vault`, `verifier-*`: OpenZeppelin account parts. They stay on soroban-sdk 28 because `stellar-accounts` 0.8.0 needs it.
- `contracts/wasm`: committed builds with `SHA256SUMS`. Scripts deploy these files.
- `packages/core`: npm, Sigstore and vault signing helpers (TypeScript, also runs in browsers)
- `packages/cli`: the `fusebell` command

## Commands

| Task | Command |
|---|---|
| Install | `npm ci` |
| TypeScript tests | `npm run test:ts` |
| Contract tests | `npm run test:contracts` |
| Format and lint | `npm run lint` |
| Rebuild wasm | `stellar contract build --out-dir contracts/wasm`, then `shasum -a 256 *.wasm > SHA256SUMS` in that folder. Needs Stellar CLI 30.1.0 or later. |

## Rules

- Never download a malicious package version. Read npm metadata only.
- Testnet only. No secret key in the repository, logs or browser bundle.
- `README.md` describes the finished product. Do not change it to match unfinished code.
- After a contract change, rebuild and commit the wasm with its checksums.
- `fusebell check` output and exit codes are public. Keep them compatible with 0.0.1.
- Scripts in this repository run the CLI with `node packages/cli/bin/fusebell.js`, not `npx`.
- Version 0.0.1 of `fusebell` is taken and 1.0.0 is reserved. Never publish from an agent.
- Measure reaction time from the `time` field of npm's package document.
