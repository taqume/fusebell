// Fails if a document names a transaction, address, number, version or link that the data files do
// not back. Needs no network.
//   npm run docs:check
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const text = (path) => readFileSync(path, "utf8");
const json = (path) => JSON.parse(text(path));

const DATA = [
  "deployment.json",
  "docs/evidence.json",
  "docs/transactions.json",
  "apps/demo/data/recorded-run.json",
];
/** Contracts that only a document names, with the reason. */
const ONLY_IN_DOCUMENTS = new Map([
  ["CASPT44FBIB2XSU3BVUNGLRYRCC5C6X6ZW56YHWOJZZC5H3CLUPY3UJ5", "registry of an earlier recording"],
  ["CCZDE43DK5UKEYI7V7EZ4K27PPYMVK3PXF7MZOWVRVSZIXRBUFI6BLCT", "registry of an earlier recording"],
  ["CAQWRXEG7HH532JRYZGZTWTTLNOSZUEMYMR3PRJJTGXI7SJSVDUJ4RZQ", "registry of an earlier recording"],
  ["CADMGLTNKZ4AKJXC7O2QI55KT3GXPIGJ4NKBCM7UG5IWJCW6AHWDR5HK", "wallet made with Smart Account Kit"],
  ["CDCL2C52MIGPO57KZCYYFBKHSZIAYF5A5GCDXANN6EXGI3B4IB2IXY5R", "Smart Account Kit's demo wallet"],
  ["CADAQDAE2Z6L6PDZ7FI4YFH4BRN5KH2QNOZ5KBYULCBIZZOKTAEW4RVC", "account with Woxie's contract"],
  ["CCIWU6NBDIPYJE25YQ3K7I62VHCZIK5K5LX5KZUHEGPPL2LBEDHXIIIZ", "account with Veil's contract"],
]);
/**
 * A new version of the CLI is approved and published before the action may run it. Until then this
 * is the version that the action still runs, such as "1.1.0". Otherwise null.
 */
const VERSION_STILL_IN_USE = null;
const TABLE = {
  Registry: "registry",
  "Account policy": "policy",
  "Demo vault": "demoVault",
};

const data = DATA.map(text).join("\n");
const deployment = json("deployment.json");
const evidence = json("docs/evidence.json");
const cli = json("packages/cli/package.json").version;
const readme = text("README.md");
const documents = execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8" }).trim().split("\n");

const problems = new Set();
const expect = (condition, problem) => condition || problems.add(problem);

for (const path of documents) {
  const page = text(path);
  for (const [, hash] of page.matchAll(/\/testnet\/tx\/(\w+)/g)) {
    expect(hash.length === 64 && data.includes(hash), `${path}: unknown transaction ${hash}`);
  }
  for (const [address] of page.matchAll(/\b[CG][A-Z2-7]{55}\b/g)) {
    const known = data.includes(address) || ONLY_IN_DOCUMENTS.has(address);
    expect(known, `${path}: unknown address ${address}`);
  }
  // The visible short form has to belong to the address behind it.
  for (const [, short, id] of page.matchAll(/\[`(\w{8,})…?`\]\([^)]*\/testnet\/(?:tx|contract)\/(\w+)\)/g)) {
    expect(id.startsWith(short), `${path}: ${short} links to ${id}`);
  }
  for (const [, link] of page.matchAll(/(?:\]\(|(?:href|src|srcset)=")([^)"\s]+)/g)) checkLink(path, link);
}

function checkLink(path, link) {
  if (/^[a-z]+:/.test(link)) return;
  const [file, section] = link.split("#");
  const target = file ? normalize(join(dirname(path), file)) : path;
  if (!existsSync(target)) return expect(false, `${path}: no file for ${link}`);
  if (section && target.endsWith(".md")) {
    expect(sections(text(target)).has(section), `${path}: no section for ${link}`);
  }
}

/** The names GitHub gives to the headings of a page. */
function sections(page) {
  const headings = page.replace(/```[^]*?```/g, "").matchAll(/^#+ (.+)$/gm);
  return new Set(
    Array.from(headings, ([, heading]) =>
      heading
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, "")
        .trim()
        .replaceAll(" ", "-"),
    ),
  );
}

// ---- The main deployment ----

for (const key of ["registry", "policy"]) {
  expect(evidence[key] === deployment[key], `docs/evidence.json: ${key} is not the deployed one`);
}
for (const [title, key] of Object.entries(TABLE)) {
  const [, address] = readme.match(new RegExp(`^\\| ${title} \\| \\[\`(\\w+)\``, "m")) ?? [];
  expect(address === evidence[key], `README.md: ${title} is ${address}, not ${evidence[key]}`);
}
expect(
  readme.includes(`[Contract on testnet](https://stellar.expert/explorer/testnet/contract/${deployment.registry})`),
  "README.md: the first link to the contract is not the deployed registry",
);
for (const path of ["fusebell.json", "packages/cli/fusebell.json", "examples/demo-wallet/fusebell.json"]) {
  expect(json(path).registry === deployment.registry, `${path}: not the deployed registry`);
}

// ---- Measured numbers ----

const { genuine, altered, contractTests, endToEndTests, judgeSeconds } = evidence.measured;
const countLines = (pattern, ...paths) =>
  execFileSync("git", ["grep", "-c", pattern, "--", ...paths], { encoding: "utf8" })
    .trim()
    .split("\n")
    .reduce((sum, line) => sum + Number(line.split(":").at(-1)), 0);
const written = countLines("#\\[test\\]", "contracts");
const typescriptTests = countLines("^test(", "packages/*/test/*.test.js", "apps/*/test/*.test.js");
expect(contractTests === written, `docs/evidence.json: ${contractTests} contract tests, not ${written}`);
const number = (value) => value.toLocaleString("en-US");
function secondsToRefusal({ publishedAt, account }) {
  return Math.round((Date.parse(account.refusedAt) - Date.parse(publishedAt)) / 1_000);
}
// Every catch counts, the slow ones too.
const caught = evidence.catches.map(({ seconds }) => seconds).sort((a, b) => a - b);
expect(caught.length % 2 === 1, "docs/evidence.json: an even number of catches has no one in the middle");
for (const { version, seconds } of evidence.catches) {
  const row = new RegExp(`^\\| ${version.replaceAll(".", "\\.")} \\|.*\\*\\*${seconds} s\\*\\*`, "m");
  expect(row.test(text("docs/EVIDENCE.md")), `docs/EVIDENCE.md does not list the catch of ${version}`);
}
for (const sentence of [
  `after ${caught[(caught.length - 1) / 2]} seconds in the median and ${caught.at(-1)} at the longest`,
  `**${number(genuine.accepted)} of ${number(genuine.tested)}** real npm signatures pass`,
  `**${number(altered.refused)} of ${number(altered.tested)}** altered copies are refused`,
  `**${contractTests} contract tests**`,
  `${typescriptTests} TypeScript tests`,
  `${endToEndTests} end-to-end tests`,
  `about ${Math.round(judgeSeconds / 60)} minutes`,
  `caught by our watcher in ${evidence.ownPackage.seconds} s`,
  `It took ${secondsToRefusal(evidence.ownPackage)} seconds on a real npm release`,
]) {
  expect(readme.includes(sentence), `README.md does not say "${sentence}"`);
}

// ---- The version of the CLI ----

const inUse = VERSION_STILL_IN_USE ?? cli;
expect(VERSION_STILL_IN_USE !== cli, "scripts/check-docs.mjs: VERSION_STILL_IN_USE has to be null again");
/** Up to CLI 1.2.0 the action started it with npx. */
const runs = (action) =>
  action.includes(`VERSION: ${inUse}\n`) || action.includes(`npx --yes fusebell@${inUse} gate`);
expect(runs(text("action.yml")), `action.yml: not ${inUse}`);
const [ref, tested] = ["README.md", ".github/workflows/ci.yml"].map(
  (path) => text(path).match(/uses: taqume\/fusebell@(\S+)/)?.[1],
);
expect(ref && ref === tested, `README.md names the action at ${ref}, ci.yml tests it at ${tested}`);
// A tag of the CLI holds the action of the version before, so the action is named by its commit.
// CI's checkout has no history. There this check is left out.
const shallow = execFileSync("git", ["rev-parse", "--is-shallow-repository"], { encoding: "utf8" }).trim() === "true";
if (!shallow) {
  const used = execFileSync("git", ["show", `${ref}:action.yml`], { encoding: "utf8" });
  expect(runs(used), `the action at ${ref} does not run ${inUse}`);
}

if (problems.size) {
  console.error(`${problems.size} problem(s) in the documents`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exitCode = 1;
} else {
  console.log(`OK  ${documents.length} documents agree with the data files`);
}
