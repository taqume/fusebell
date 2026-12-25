// Records the run that the site plays when it opens.
//   node scripts/record-replay.mjs      after npm run build
import { readFileSync, writeFileSync } from "node:fs";
import { TESTNET, fromHex } from "@fusebell/core";
import { runAttack } from "../apps/demo/build/attack.js";
import { explorer } from "./lib/testnet.mjs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const deployment = read("../deployment.json");
const { before, repository, ...release } = read("../apps/demo/data/nx-devkit-21.5.0.json");

const run = await runAttack({
  network: TESTNET,
  deployment,
  registry: deployment.replayRegistry,
  release: { ...release, signature: fromHex(release.signature) },
  before,
  repository,
  window: 20,
  onEvent: ({ step, hash, at }) => console.log(at, step.padEnd(8), explorer.transaction(hash)),
});
writeFileSync(
  new URL("../apps/demo/data/recorded-run.json", import.meta.url),
  `${JSON.stringify(run, null, 2)}\n`,
);
