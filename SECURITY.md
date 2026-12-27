# Security

Fusebell runs on Stellar testnet and holds no real money. An audit comes before mainnet.

## Report a vulnerability

Please report it in private: open the [Security tab](https://github.com/taqume/fusebell/security) of this repository and choose **Report a vulnerability**. Only the maintainers see the report. Do not open a public issue for it.

These help us to repeat it:

- the part it is in, and its version, commit or contract address
- the steps, or a failing test
- what someone could gain with it

## In scope

- The [contracts](contracts): registry, account policy, vault and passkey verifiers
- The [`fusebell`](https://www.npmjs.com/package/fusebell) package in its newest version, and the [GitHub Action](action.yml)
- The watcher, the site and the approval page
- The way a release of `fusebell` is approved and published

Most interesting are ways to record a false incident, to hide a true one, to take a bounty or a deposit that belongs to someone else, or to pay a new recipient with one device while an account is locked.

## Out of scope

- What the [threat model](docs/THREAT_MODEL.md) already lists as a limit
- npm, Sigstore, GitHub and Stellar themselves. Please report to them
- Floods of requests to our sites or to public servers

Please test with accounts and packages of your own. `npm run judge` sets up fresh accounts on testnet, and `npx fusebell init` registers your own package. Never install a malicious package to show a problem. Its public metadata is enough.
