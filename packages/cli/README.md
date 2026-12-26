# fusebell

Put a bounty on your own compromise. When an npm package is hijacked, npm's own signature on the bad release proves it on Stellar, whoever brings it first is paid, and subscribed accounts ask for a second device.

```sh
npx fusebell check @nx/devkit   # who can publish it, and how often releases have a publish record
npx fusebell init               # team account, rules and bounties for your packages
npx fusebell sign <file>        # a second member signs what a team step prepared
npx fusebell fund 100           # pay 100 XLM into the bounty
npx fusebell gate               # stop on dependencies that are too young, reported or not approved
npx fusebell stage              # compare the version that waits on npm with the approved file
npx fusebell watch              # find and prove unauthorised releases
npx fusebell --help
```

`check`, `gate` and `--help` need no key. `stage` needs none either, only `npm login` and npm 11.15.0 or later. It never approves anything itself. Everything else reads yours from `FUSEBELL_IDENTITY`, a Stellar CLI identity, or from `FUSEBELL_SECRET`, never from the command line.

It installs no other package. The Stellar SDK and its helpers are bundled, with [their licences](lib/THIRD_PARTY_LICENSES.txt).

Runs on Stellar testnet and has not been audited. [Source, design and threat model](https://github.com/taqume/fusebell)
