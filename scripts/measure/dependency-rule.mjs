// Measures how often the dependency rule would have raised a false alarm on popular packages.
// Reads npm metadata only. Writes docs/measurements/dependency-rule.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { assessDependencyRule, getPackage } from "@fusebell/core";

/** Popular packages, chosen for their downloads and their use in wallets, not for their result. */
const PACKAGES = `
axios chalk debug @solana/web3.js xrpl @injectivelabs/sdk-ts @ledgerhq/connect-kit
@stellar/stellar-sdk @stellar/stellar-base @stellar/freighter-api
@creit.tech/stellar-wallets-kit viem wagmi ethers ox abitype @wagmi/core @walletconnect/core
@reown/appkit @noble/curves @noble/hashes @scure/base bignumber.js buffer eventsource feaxios
@ethersphere/bee-js keyv cacheable react react-dom next vite esbuild rollup zod typescript
lodash @metamask/sdk @metamask/utils @coinbase/wallet-sdk @coinbase/cdp-sdk @privy-io/react-auth
thirdweb @openzeppelin/contracts hardhat @safe-global/protocol-kit permissionless sha.js toml
randombytes urijs base32.js @lobstrco/signer-extension-api @albedo-link/intent
@tanstack/react-query zustand valtio socket.io-client ws undici node-fetch follow-redirects
form-data proxy-from-env tensorlake @subql/common smart-account-kit passkey-kit
@openzeppelin/relayer-sdk @simplewebauthn/browser
`
  .split(/\s+/)
  .filter(Boolean);
const REQUESTS_AT_ONCE = 8;

const rows = [];
const queue = [...PACKAGES];
await Promise.all(
  Array.from({ length: REQUESTS_AT_ONCE }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const pkg = await getPackage(name);
      const { releases, falseAlarms, rate, offered } = assessDependencyRule(pkg);
      rows.push({ name, releases, falseAlarms, rate: Number(rate.toFixed(4)), offered });
    }
  }),
);
rows.sort((a, b) => (a.name < b.name ? -1 : 1));

const sum = (list, value) => list.reduce((total, row) => total + value(row), 0);
const offered = rows.filter((row) => row.offered);
const alarms = sum(offered, (row) => row.falseAlarms.length);
const result = {
  measuredAt: new Date().toISOString(),
  method:
    "Up to 50 latest stable releases per package, from its first publish record on. " +
    "A release without a record counts as a false alarm. The rule is offered from 90% coverage " +
    "and 10 releases. Known hijacked releases are removed from npm and therefore not counted.",
  packages: rows.length,
  releases: sum(rows, (row) => row.releases),
  offeredPackages: offered.length,
  offeredReleases: sum(offered, (row) => row.releases),
  falseAlarms: alarms,
  falseAlarmRate: Number((alarms / sum(offered, (row) => row.releases)).toFixed(4)),
  rows,
};
const folder = new URL("../../docs/measurements/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("dependency-rule.json", folder), `${JSON.stringify(result, null, 2)}\n`);
console.log({ ...result, rows: undefined });
