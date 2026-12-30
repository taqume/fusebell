# fusebell

Stops npm installs that are too young, reported or not approved, and proves hijacked releases on Stellar testnet. npm's own signature on the bad release is the proof: whoever brings it first is paid, and accounts that follow the package ask for a second device.

## In any project

No key, no account, no setup.

```sh
npx fusebell gate               # check the lock file of npm, pnpm or Yarn
npx fusebell check @nx/devkit   # who can publish it, and how often releases have a publish record
```

`gate` stops on releases younger than 72 hours, on files npm does not list, on releases that their registered team did not approve on Stellar, and on every version of a package while its team has an incident open.

A project that knows the team behind a package can name its account in `fusebell.json`. Another account then stops the gate:

```json
{ "accounts": { "some-wallet-sdk": "G..." } }
```

## For a team

Your team is three people with a Stellar testnet key each. Two of them sign every step.

| Command | What it does |
|---|---|
| `init` | Creates the team's account, the rules and the bounties. Run it again to add packages |
| `sign <file>` | A second member checks and signs what a step prepared |
| `fund 100` | Pays 100 XLM into the bounty |
| `guards <package> <G...>` | Names up to five people who may raise `panic` alone |
| `pack`, `approve <file>`, `revoke <version>` | Build a release, approve its exact file, take an approval back |
| `gate <file>`, `stage` | Is this file, or the version that waits on npm, the approved one? |
| `accept <package@version>` | Lets one young dependency through |
| `watch` | Finds and proves unauthorised releases |
| `collect` | Fetches a bounty that could not be paid when you won it |
| `status` | Incidents, bounties and watchers. `--json` for scripts, exits with 1 while an incident is open |
| `panic`, `clear` | Lock the accounts that follow you at once, close an incident |
| `add-key` | Follows npm to a new signing key. Counts after seven days |
| `retire`, `leave`, `withdraw` | End a rule, announce the end of a bounty, take it back |

`status`, `pack` and `stage` need no key. `stage` needs `npm login` and npm 11.15.0 or later, and never approves anything itself. The other commands read your key from `FUSEBELL_IDENTITY`, a Stellar CLI identity, or from `FUSEBELL_SECRET`, never from the command line.

## For a wallet

```sh
npm i fusebell @stellar/stellar-sdk
npx fusebell verifier wallet.example   # the contract that checks passkeys of your site
```

`fusebell/core` is the library, with types: `subscribe` adds a second device and the policy to an OpenZeppelin smart account, and tries the device before the account depends on it. `readAccount`, `previewPayment`, `explainRefusal` and `replaceSigner` serve your screens. [A whole program](https://github.com/taqume/fusebell/blob/main/examples/subscribe/subscribe.mjs)

---

`npx fusebell` installs no other package. The Stellar SDK and its helpers are bundled, with [their licences](lib/THIRD_PARTY_LICENSES.txt).

Runs on Stellar testnet and has not been audited. [Source, design and threat model](https://github.com/taqume/fusebell)
