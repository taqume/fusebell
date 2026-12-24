// Records the incident of our own npm package in docs/evidence.json, after a watcher proved it.
//   npm run evidence:own -- <version> <transaction of the report>
import { readFileSync, writeFileSync } from "node:fs";
import { getPackage, readReleases, toHex } from "@fusebell/core";
import { server } from "./lib/testnet.mjs";

const NAME = "fusebell-demo-wallet";
const FILE = new URL("../docs/evidence.json", import.meta.url);

const [version, hash] = process.argv.slice(2);
if (!version || !/^[0-9a-f]{64}$/.test(hash ?? "")) {
  throw new Error("Usage: npm run evidence:own -- <version> <transaction hash>");
}
const evidence = JSON.parse(readFileSync(FILE, "utf8"));
const ref = { name: NAME, owner: evidence.team };
const [{ releases }, states, transaction] = await Promise.all([
  getPackage(NAME, { fresh: true }),
  readReleases(server, evidence.registry, ref, [version]),
  server.getTransaction(hash),
]);
const release = releases.find((candidate) => candidate.version === version);
if (!release?.publishedAt) throw new Error(`npm does not list ${NAME}@${version}`);
if (!states.get(version).closed) throw new Error("The registry has no report of this release");
if (transaction.status !== "SUCCESS") throw new Error(`Transaction ${hash}: ${transaction.status}`);

const at = new Date(Number(transaction.createdAt) * 1_000);
const { sealedAt } = evidence.ownPackage?.transaction === hash ? evidence.ownPackage : {};
evidence.ownPackage = {
  registry: evidence.registry,
  ...ref,
  version,
  integrity: release.integrity,
  signature: toHex(release.signatures[0].raw),
  transaction: hash,
  publishedAt: release.publishedAt.toISOString(),
  ...(sealedAt && { sealedAt }),
  reportedAt: at.toISOString(),
  seconds: Math.round((at - release.publishedAt) / 1_000),
};
evidence.incidents = [
  ...evidence.incidents.filter((incident) => incident.hash !== hash),
  { registry: evidence.registry, package: NAME, version, at: at.toISOString(), hash },
];
writeFileSync(FILE, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`Reported ${evidence.ownPackage.seconds} seconds after npm published it`);
