// One round of the second watcher. .github/workflows/watch.yml runs it every five minutes.
//   WATCHER_SECRET=S... node scripts/watch-once.mjs
import { readFileSync } from "node:fs";
import { TESTNET } from "@fusebell/core";
import { connect, folderStore, tick } from "@fusebell/watcher";
import { Keypair } from "@stellar/stellar-sdk/base";

const { WATCHER_SECRET: secret, WATCHER_RPC: rpcUrl } = process.env;
if (!secret) throw new Error("WATCHER_SECRET is not set");

const { registry, packages, watchers } = JSON.parse(
  readFileSync(new URL("../docs/evidence.json", import.meta.url), "utf8"),
);
const network = { ...TESTNET, ...(rpcUrl && { rpcUrl }) };
const hunter = Keypair.fromSecret(secret.trim());
const chain = connect({ network, registry, hunter });
const peers = watchers.filter(({ address }) => address !== hunter.publicKey());
const result = await tick({ chain, packages, peers, evidence: folderStore(".fusebell/evidence") });
console.log(JSON.stringify(result, null, 2));
// A red run is the simplest alarm for a watcher that cannot see everything.
process.exitCode = result.status === "ok" ? 0 : 1;
