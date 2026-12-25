// Creates Fusebell's contracts on Stellar testnet and writes their addresses to deployment.json.
//   npm run deploy
//   npm run deploy -- --registries    new registries only, all other contracts stay in use
// Run it again after a testnet reset. The contracts have no admin, so the keys used here are
// thrown away.
import { readFileSync, writeFileSync } from "node:fs";
import { REKOR_KEY, publicKeyPoint, utf8 } from "@fusebell/core";
import { Address, hash, nativeToScVal } from "@stellar/stellar-sdk/base";
import { currentNpmKey } from "./lib/evidence.mjs";
import { XLM, create, createAccounts, explorer, upload } from "./lib/testnet.mjs";

/** Host of the approval page. Passkeys made on any other site are refused. */
const APPROVAL_HOST = process.env.APPROVAL_HOST ?? "fusebell-approve.vercel.app";
/** Host of the site. The approval page answers no other. */
const SITE_HOST = process.env.SITE_HOST ?? "fusebell.vercel.app";

/** Seconds. The site's live replay cannot wait half an hour, so it has a registry of its own. */
const PERIODS = {
  registry: { approvalLag: 900, window: 1_800 },
  replayRegistry: { approvalLag: 10, window: 20 },
};

const FILE = new URL("../deployment.json", import.meta.url);
const registriesOnly = process.argv.includes("--registries");

const [a, b, c, d] = await createAccounts(4);
const registry = await upload(a, "registry");
const createRegistry = (source, { approvalLag, window }) =>
  create(source, registry.wasmHash, [
    nativeToScVal(currentNpmKey()),
    nativeToScVal(publicKeyPoint(REKOR_KEY)),
    Address.fromString(XLM).toScVal(),
    nativeToScVal(approvalLag, { type: "u64" }),
    nativeToScVal(window, { type: "u64" }),
  ]);

/** Accounts hold these addresses, and none of them depends on a registry's code. */
async function createOthers() {
  const [policy, vault, [ed25519, passkey]] = await Promise.all([
    upload(b, "policy"),
    upload(c, "vault"),
    upload(d, "verifier_ed25519").then(async (first) => [first, await upload(d, "verifier_passkey")]),
  ]);
  const policyContract = await create(b, policy.wasmHash, []);
  const deviceVerifier = await create(d, ed25519.wasmHash, []);
  const host = nativeToScVal(hash(utf8(APPROVAL_HOST)));
  const passkeyVerifier = await create(d, passkey.wasmHash, [host]);
  return {
    siteHost: SITE_HOST,
    approvalHost: APPROVAL_HOST,
    policy: policyContract.address,
    deviceVerifier: deviceVerifier.address,
    passkeyVerifier: passkeyVerifier.address,
    vaultWasm: Buffer.from(vault.wasmHash).toString("hex"),
  };
}

const others = registriesOnly ? JSON.parse(readFileSync(FILE, "utf8")) : await createOthers();
const main = await createRegistry(a, PERIODS.registry);
const replay = await createRegistry(a, PERIODS.replayRegistry);
const deployment = {
  network: "testnet",
  deployedAt: new Date().toISOString(),
  siteHost: others.siteHost,
  approvalHost: others.approvalHost,
  token: XLM,
  registry: main.address,
  replayRegistry: replay.address,
  policy: others.policy,
  deviceVerifier: others.deviceVerifier,
  passkeyVerifier: others.passkeyVerifier,
  vaultWasm: others.vaultWasm,
};
writeFileSync(FILE, `${JSON.stringify(deployment, null, 2)}\n`);
for (const [name, value] of Object.entries(deployment)) {
  console.log(name.padEnd(16), /^C[A-Z2-7]{55}$/.test(value) ? explorer.contract(value) : value);
}
await import("./extend.mjs");
