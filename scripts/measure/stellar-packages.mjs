// Measures how many npm packages built on Stellar's SDK publish without a signed publish record.
// Reads npm metadata only. Writes docs/measurements/stellar-packages.json, without package names.
import { mkdirSync, writeFileSync } from "node:fs";
import { NPM_REGISTRY, encodeName } from "@fusebell/core";

const SEARCHES = [
  "stellar", "soroban", "keywords:stellar", "keywords:soroban", "stellar wallet", "stellar-sdk",
  "keywords:freighter", "soroban sdk", "stellar passkey", "stellar defi",
];
const MIN_MONTHLY_DOWNLOADS = 500;
const REQUESTS_AT_ONCE = 16;
const SDK = /^(@stellar\/.+|stellar-sdk|stellar-base|soroban-client)$/;

async function read(path) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${NPM_REGISTRY}/${path}`);
    if (response.ok) return response.json();
    if (attempt === 4) throw new Error(`npm answered ${response.status} for ${path}`);
    await new Promise((resolve) => setTimeout(resolve, 2_000 * 2 ** attempt));
  }
}

const names = new Set();
for (const text of SEARCHES) {
  for (const from of [0, 250]) {
    const query = new URLSearchParams({ text, size: "250", from: String(from) });
    const { objects } = await read(`-/v1/search?${query}`);
    for (const { package: found, downloads } of objects) {
      if (downloads.monthly >= MIN_MONTHLY_DOWNLOADS) names.add(found.name);
    }
  }
}

const rows = [];
const queue = [...names];
await Promise.all(
  Array.from({ length: REQUESTS_AT_ONCE }, async () => {
    for (let name = queue.pop(); name; name = queue.pop()) {
      const document = await read(encodeName(name));
      const latest = document.versions?.[document["dist-tags"]?.latest];
      const needs = Object.keys({ ...latest?.dependencies, ...latest?.peerDependencies });
      if (!latest || ![name, ...needs].some((n) => SDK.test(n))) continue;
      rows.push({
        recorded: Boolean(latest.dist.attestations),
        accounts: document.maintainers?.length ?? 0,
      });
    }
  }),
);

const unrecorded = rows.filter((row) => !row.recorded);
const result = {
  measuredAt: new Date().toISOString(),
  method:
    "npm search for Stellar and Soroban terms. Counts packages that are or need a Stellar SDK " +
    `package and have at least ${MIN_MONTHLY_DOWNLOADS} downloads a month. Looks at the latest release.`,
  packages: rows.length,
  withoutRecord: unrecorded.length,
  withoutRecordAndOneAccount: unrecorded.filter((row) => row.accounts === 1).length,
};
const folder = new URL("../../docs/measurements/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("stellar-packages.json", folder), `${JSON.stringify(result, null, 2)}\n`);
console.log(result);
