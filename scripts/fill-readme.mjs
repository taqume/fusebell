// Writes the measured values into docs/EVIDENCE.md and README.md. Never invents one: if any value
// is missing, README.md stays as it is and the missing ones are listed.
//   npm run readme:fill
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(file(path), "utf8"));
const deployment = read("deployment.json");
const evidence = read("docs/evidence.json");
const rule = read("docs/measurements/dependency-rule.json");
const { transactions: tx, links = {}, measured = {}, ownPackage } = evidence;

const EXPLORER = "https://stellar.expert/explorer/testnet";
const transaction = (hash) => hash && `[\`${hash.slice(0, 8)}\`](${EXPLORER}/tx/${hash})`;
const contract = (address) => address && `${EXPLORER}/contract/${address}`;
const number = (value) => value?.toLocaleString("en-US");

const ROWS = [
  ["Accounts ready, the theft is still valid", tx.ready],
  ["npm's real signature on @nx/devkit 21.5.0 claimed", tx.claimed],
  ["Thief's transfer from the vault, refused", tx.refused],
  ["Same theft without Fusebell, paid", tx.stolen],
  ["Rent to a saved recipient during the lock, paid", tx.rent],
  ["Claim settled after 30 minutes, bot paid", tx.settled],
  ["False claim against a healthy release", tx.falseClaim],
  ["The false claim refuted, half of its deposit in the bounty", tx.refuted],
  ["Unapproved release of our own package reported", ownPackage?.transaction],
];

const VALUES = {
  "REAL_LINK: live demo": links.demo,
  "REAL_LINK: demo video": links.video,
  "REAL_LINK: public repository": links.repository,
  "REAL_LINK: registry contract on stellar.expert": contract(deployment.registry),
  "REAL_TX: report settled": transaction(tx.settled),
  "REAL_TX: thief refused": transaction(tx.refused),
  "REAL_TX: unprotected account emptied": transaction(tx.stolen),
  "REAL_TX: saved recipient paid": transaction(tx.rent),
  "REAL_TX: false claim refuted": transaction(tx.refuted),
  "REAL_TX: own package report": transaction(ownPackage?.transaction),
  "REAL_ADDRESS: registry": deployment.registry,
  "REAL_ADDRESS: policy": deployment.policy,
  "REAL_ADDRESS: demo vault": evidence.demoVault,
  "REAL_NUMBER: seconds from npm publish to lock": number(ownPackage?.seconds),
  "REAL_NUMBER: judge run minutes": measured.judgeSeconds && String(Math.ceil(measured.judgeSeconds / 60)),
  "REAL_NUMBER: XLM per report": measured.reportFee,
  "REAL_NUMBER: genuine npm signatures accepted": number(measured.genuine?.accepted),
  "REAL_NUMBER: genuine npm signatures tested": number(measured.genuine?.tested),
  "REAL_NUMBER: altered signatures refused": number(measured.altered?.refused),
  "REAL_NUMBER: altered signatures tested": number(measured.altered?.tested),
  "REAL_NUMBER: stable releases measured": number(rule.releases),
  "REAL_NUMBER: popular packages measured": number(rule.packages),
  "REAL_NUMBER: false alarm rate": `${(rule.falseAlarmRate * 100).toFixed(1)}%`,
  "REAL_NUMBER: contract tests": number(measured.contractTests),
  "REAL_NUMBER: end-to-end tests": number(measured.endToEndTests),
  "project logo -image-":
    '<picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg"><img src="docs/media/logo.svg" alt="Fusebell" width="320"></picture>',
  "short looping recording -image-": existsSync(file("docs/media/replay.gif"))
    ? "![One stolen key, two accounts: one loses 3,000, one refuses](docs/media/replay.gif)"
    : undefined,
};

const BLOCK = /(<!-- transactions -->\n)[^]*?(<!-- \/transactions -->)/;
const table = ["| What happened | Transaction |", "|---|---|"];
for (const [what, hash] of ROWS) table.push(`| ${what} | ${transaction(hash) ?? "not yet"} |`);
const page = readFileSync(file("docs/EVIDENCE.md"), "utf8");
writeFileSync(file("docs/EVIDENCE.md"), page.replace(BLOCK, `$1${table.join("\n")}\n$2`));

const missing = new Set();
const readme = readFileSync(file("README.md"), "utf8");
const filled = readme.replace(
  /\{(REAL_[^}]+)\}|\[([^\]]*-image-)[^\]]*\]/g,
  (marker, real, image) => {
    const value = VALUES[real ?? image];
    if (!value) missing.add(marker);
    return value ?? marker;
  },
);
if (missing.size) {
  console.error(`README.md not changed. Missing in docs/evidence.json or docs/media:`);
  for (const marker of missing) console.error(`  ${marker}`);
  process.exitCode = 1;
} else if (filled === readme) {
  console.log("docs/EVIDENCE.md updated. README.md has no {REAL_...} marker, so it did not change.");
  console.log("Edit it by hand, then run: npm run docs:check");
} else {
  writeFileSync(file("README.md"), filled);
  console.log("README.md filled");
}
