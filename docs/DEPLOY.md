# Deploy your own copy

Everything runs on Stellar testnet and on free plans.

## Contracts

```sh
npm ci --ignore-scripts
npm run deploy
```

This checks the committed wasm files against `SHA256SUMS`, creates the contracts with throwaway accounts, pays 170 days of rent and writes [deployment.json](../deployment.json). The site and the approval page read that file. For other domains, set `SITE_HOST` and `APPROVAL_HOST` first. The approval page answers one site only, and the passkey verifier accepts passkeys of one approval page only.

Accounts hold the addresses of the policy and the verifiers, and none of them depends on a registry's code. After a change of the registry alone, keep them and create new registries only:

```sh
npm run deploy -- --registries
```

Accounts that subscribed before keep the old registry. Each owner moves their account with two devices (`set_packages` on the policy, `setPackages` in `fusebell/core`), while the account is not locked. Keep the watchers on the old registry until then, and register your packages in the new one first.

After a change of the policy as well, `npm run deploy -- --contracts` creates new registries and a new policy. An account with the old policy keeps it until its owner adds the new one. The vault's code and both verifiers stay, so passkeys keep working.

After a testnet reset, run the first command again, then create the evidence again and publish both sites.

To build the wasm files yourself you need Rust and the Stellar CLI 30.1.0:

```sh
stellar contract build --locked --out-dir contracts/wasm
cd contracts/wasm && shasum -a 256 -c SHA256SUMS
```

## Evidence

The team and the watchers are Stellar CLI identities on your computer. They never enter the repository.

```sh
for name in member-1 member-2 member-3 watcher-1 watcher-2; do
  stellar keys generate fusebell-$name
done
npm run evidence        # about 35 minutes, it waits for a real challenge window
npm run extend          # pays 170 days of rent for the packages' records too
```

## Sites

Create two Vercel projects from this repository.

| Project | Root directory | Environment |
|---|---|---|
| `fusebell` | `apps/demo` | `WATCHER_SECRET`, `TICK_SECRET` |
| `fusebell-approve` | `apps/approve` | none |

Both must stay on different domains. Subdomains of `vercel.app` count as different sites.

## Watchers

`WATCHER_SECRET` is the secret key of a testnet account that does nothing else. Print it with `stellar keys secret fusebell-watcher-1` and paste it into Vercel. `TICK_SECRET` is a long random text, for example from `openssl rand -hex 32`.

**First watcher.** Vercel runs it. A Cloudflare Worker wakes it every minute, and as soon as npm's list of changes names one of your packages. Put your site into `TICK_URL` and your packages into `PACKAGES` in [wrangler.jsonc](../apps/cron/wrangler.jsonc):

```sh
cd apps/cron
npx wrangler deploy
npx wrangler secret put TICK_SECRET     # the same text as in Vercel
```

**Second watcher.** Add the repository secret `WATCHER_SECRET` with the key of `fusebell-watcher-2`. [watch.yml](../.github/workflows/watch.yml) has a schedule, but GitHub skips most of it. So the Cloudflare Worker starts it every five minutes. Create a fine-grained GitHub token for this repository only, with the permission *Actions: read and write*, and set your repository in `WATCH_URL`:

```sh
cd apps/cron && npx wrangler secret put GITHUB_TOKEN
```

**Your own.** In a folder with a `fusebell.json`:

```sh
FUSEBELL_IDENTITY=<your Stellar CLI identity> npx fusebell watch
```

## Releases of the CLI

[publish.yml](../.github/workflows/publish.yml) sends a new version to npm when a tag such as `v1.0.2` is pushed. It uses npm's [trusted publishing](https://docs.npmjs.com/trusted-publishers), so there is no token to steal, and npm adds a publish record. The version is only [staged](https://docs.npmjs.com/staged-publishing). It goes live after a maintainer approves it with 2FA.

Set it up once, on npmjs.com under *fusebell → Settings*:

1. **Trusted publisher.** Choose GitHub Actions and enter the owner `taqume`, the repository `fusebell` and the workflow `publish.yml`. Leave the environment empty, and do not allow `npm publish`. npm drops the entry if nothing is published through it within two days, so add it just before a release.
2. **Publishing access.** After the first release this way, choose *Require two-factor authentication and disallow tokens*.

The CLI is registered in its own [fusebell.json](../packages/cli/fusebell.json), so every release needs the team's approval on Stellar before npm lists it. Keep this order. A release that npm lists without a counting approval is an incident, and an incident cannot be erased.

1. Set the version and push the commit, without a tag:

   ```sh
   npm version 1.3.0 --workspace packages/cli --no-git-tag-version
   git commit -am "chore: release the CLI as 1.3.0"
   git push origin main
   ```

2. On that commit and Node 24, build the file and approve it. A second member signs:

   ```sh
   cd packages/cli
   node bin/fusebell.js pack
   node bin/fusebell.js approve fusebell-1.3.0.tgz
   node bin/fusebell.js sign approve.fusebell-tx
   ```

3. Wait 15 minutes, until the gate says *is approved*. Only then push the tag:

   ```sh
   node bin/fusebell.js gate fusebell-1.3.0.tgz
   git tag v1.3.0 && git push origin v1.3.0
   ```

   If a new registry replaces the old one with this release, approve the file in both first, as below.

4. The workflow builds the file again and runs the same gate on it. Without a counting approval of this very file it stops. Only the file that passed is staged on npm, with npm's publish record.

5. Compare what npm holds with the approved file:

   ```sh
   node bin/fusebell.js stage
   ```

   It downloads the waiting file without installing it, and checks it against the approval on Stellar. Then it prints the command to run: `npm stage approve <id>`, which asks for 2FA, or `npm stage reject <id>`. It needs `npm login` and npm 11.15.0 or later.

### The first release after a change of the registry

The same file needs the approval of two members in **both** registries, each at least 15 minutes before the tag. Until the sites are published again, the watchers read the old registry. A release without an approval there is an incident in it: they report it and take the bounty. Later anybody else can do the same, because the old registry stays.

1. Approve the file in the new registry, with steps 1 and 2 above, and do not push the tag.
2. Put the old address into `registry` in `packages/cli/fusebell.json`. Do not commit this change. The file is not part of the package, so the digest stays the same.
3. Run `approve` and `sign` again for the same `.tgz`. Do not pack it again.
4. Wait 15 minutes and check the approval in the old registry. Up to CLI 1.2.0, registries keep releases under another key. A later CLI does not find their approvals and says *is not approved*, so use the published one:

   ```sh
   npx fusebell@1.2.0 gate fusebell-1.3.0.tgz
   ```

5. Take the change back with `git restore fusebell.json`, and check the new registry:

   ```sh
   node bin/fusebell.js gate fusebell-1.3.0.tgz
   ```

Push the tag only if both say *is approved* about this one file. Each gate compares its digest with the approval.
