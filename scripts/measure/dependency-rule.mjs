// Measures how often the dependency rule would have raised a false alarm on popular packages.
// Reads npm metadata only. Writes docs/measurements/dependency-rule.json.
import { mkdirSync, writeFileSync } from "node:fs";
import {
  assessDependencyRule,
  getBuild,
  getPackage,
  readBuildProof,
  verifyBuildProof,
} from "@fusebell/core";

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

/** Retries, because this asks npm for hundreds of records. */
async function readBuild(name, version) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getBuild(name, version);
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_000 * 2 ** attempt));
    }
  }
}

/** Reads the build records of the releases the rule would have judged, oldest first. */
async function judgeBuilds(pkg, { releases, falseAlarms }) {
  const stable = pkg.releases.filter(({ version }) => !version.includes("-")).slice(-releases);
  const recorded = stable.filter(({ version }) => !falseAlarms.includes(version));
  const builds = [];
  for (const { name, version, integrity } of recorded) {
    const build = await readBuild(name, version);
    const proof = build && readBuildProof(build);
    const valid = proof && (await verifyBuildProof({ name, version, integrity }, proof));
    if (proof && !valid) throw new Error(`${name}@${version}: the signatures do not match`);
    builds.push({ version, valid: Boolean(valid), number: build?.repository, url: build?.repositoryUrl });
  }
  // A team would have named the repository of the first record.
  const expected = builds.find(({ number }) => number)?.number;
  return {
    records: builds.length,
    oldFormat: builds.filter(({ valid }) => !valid).map(({ version }) => version),
    otherRepository: builds
      .filter(({ valid, number }) => valid && number !== expected)
      .map(({ version }) => version),
    addresses: new Set(builds.map(({ url }) => url?.toLowerCase()).filter(Boolean)).size,
  };
}

const rows = [];
const queue = [...PACKAGES];
await Promise.all(
  Array.from({ length: REQUESTS_AT_ONCE }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const pkg = await getPackage(name);
      const rule = assessDependencyRule(pkg);
      const { releases, falseAlarms: withoutRecord, rate, offered } = rule;
      const row = { name, releases, withoutRecord, rate: Number(rate.toFixed(4)), offered };
      rows.push(offered ? { ...row, builds: await judgeBuilds(pkg, rule) } : row);
    }
  }),
);
rows.sort((a, b) => (a.name < b.name ? -1 : 1));

const sum = (list, value) => list.reduce((total, row) => total + value(row), 0);
const offered = rows.filter((row) => row.offered);
const withoutRecord = sum(offered, (row) => row.withoutRecord.length);
const oldFormat = sum(offered, ({ builds }) => builds.oldFormat.length);
const otherRepository = sum(offered, ({ builds }) => builds.otherRepository.length);
const alarms = withoutRecord + oldFormat + otherRepository;
const result = {
  measuredAt: new Date().toISOString(),
  method:
    "Up to 50 latest stable releases per package, from its first publish record on. " +
    "The rule is offered from 90% coverage and 10 releases. There, a false alarm is a release " +
    "without a record, with a record in the format of 2023, or built by another repository than " +
    "the package's first one on record. Known hijacked releases are removed from npm and therefore not counted.",
  packages: rows.length,
  releases: sum(rows, (row) => row.releases),
  offeredPackages: offered.length,
  offeredReleases: sum(offered, (row) => row.releases),
  buildRecords: sum(offered, ({ builds }) => builds.records),
  withoutRecord,
  oldFormat,
  otherRepository,
  renamedRepositories: offered.filter(({ builds }) => builds.addresses > 1).length,
  falseAlarms: alarms,
  falseAlarmRate: Number((alarms / sum(offered, (row) => row.releases)).toFixed(4)),
  rows,
};
const folder = new URL("../../docs/measurements/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("dependency-rule.json", folder), `${JSON.stringify(result, null, 2)}\n`);
console.log({ ...result, rows: undefined });
