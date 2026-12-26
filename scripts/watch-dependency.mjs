// The team watches one more dependency: only the given repository may build its releases.
//   npm run build && node scripts/watch-dependency.mjs <package> <GitHub's repository number> <XLM> [version]
// `fusebell init` does the same for packages with at least ten recorded releases. This is for our
// young demo dependency. Every version npm shows now counts as known, and this list cannot be
// changed later: after a release, wait until npm shows it.
// A version named at the end is left out of the known ones, so that it can be proven on a new registry.
import { readFileSync, writeFileSync } from "node:fs";
import { buildBaseline, getPackage, readRecord, utf8 } from "@fusebell/core";
import { MEMBERS, loadIdentity } from "./lib/identity.mjs";
import { connectRegistry } from "./lib/registry.mjs";
import { explorer, server, xlm } from "./lib/testnet.mjs";

const FILE = new URL("../docs/evidence.json", import.meta.url);
const FEE = xlm(50);
const WINDOW = 1_800n;

const [name, repository, bounty, unknown] = process.argv.slice(2);
if (!name || !/^\d+$/.test(repository ?? "") || !/^\d+$/.test(bounty ?? "")) {
  throw new Error("Usage: node scripts/watch-dependency.mjs <package> <repository number> <XLM> [version]");
}
const evidence = JSON.parse(readFileSync(FILE, "utf8"));
const { registry, team } = evidence;
const ref = { name, owner: team };
if (await readRecord(server, registry, ref)) throw new Error(`${name} is on record already`);

const members = MEMBERS.map(loadIdentity);
const { teamCall } = connectRegistry(registry);
const record = { name: utf8(name), owner: team };
const { allVersions } = await getPackage(name, { fresh: true });
if (unknown && !allVersions.includes(unknown)) throw new Error(`${name} has no version ${unknown}`);
const known = allVersions.filter((version) => version !== unknown);
console.log("known", known.join(", ") || "none");
const watched = await teamCall(team, members, "watch", {
  ...record,
  repository: utf8(repository),
  baseline: buildBaseline(known),
  fee: FEE,
  window: WINDOW,
});
console.log("watch", explorer.transaction(watched.hash));
const funded = await teamCall(team, members, "fund", { ...record, amount: xlm(Number(bounty)) });
console.log("fund ", explorer.transaction(funded.hash));

evidence.packages.push(ref);
writeFileSync(FILE, `${JSON.stringify(evidence, null, 2)}\n`);
