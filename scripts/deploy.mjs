// Creates Fusebell's contracts on Stellar testnet and writes their addresses to deployment.json.
//   npm run deploy
// Run it again after a testnet reset. The contracts have no admin, so the keys used here are
// thrown away.
import { writeFileSync } from "node:fs";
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

const [a, b, c, d] = await createAccounts(4);
const [registry, policy, vault, ed25519, passkey] = await Promise.all([
  upload(a, "registry"),
  upload(b, "policy"),
  upload(c, "vault"),
  upload(d, "verifier_ed25519").then(async (first) => [first, await upload(d, "verifier_passkey")]),
]).then(([r, p, v, [e, w]]) => [r, p, v, e, w]);

const createRegistry = (source, { approvalLag, window }) =>
  create(source, registry.wasmHash, [
    nativeToScVal(currentNpmKey()),
    nativeToScVal(publicKeyPoint(REKOR_KEY)),
    Address.fromString(XLM).toScVal(),
    nativeToScVal(approvalLag, { type: "u64" }),
    nativeToScVal(window, { type: "u64" }),
  ]);
const created = await Promise.all([
  createRegistry(a, PERIODS.registry),
  createRegistry(b, PERIODS.replayRegistry),
  create(c, policy.wasmHash, []),
  create(d, ed25519.wasmHash, []).then(async (first) => [
    first,
    await create(d, passkey.wasmHash, [nativeToScVal(hash(utf8(APPROVAL_HOST)))]),
  ]),
]);
const [main, replay, policyContract, [deviceVerifier, passkeyVerifier]] = created;

const deployment = {
  network: "testnet",
  deployedAt: new Date().toISOString(),
  siteHost: SITE_HOST,
  approvalHost: APPROVAL_HOST,
  token: XLM,
  registry: main.address,
  replayRegistry: replay.address,
  policy: policyContract.address,
  deviceVerifier: deviceVerifier.address,
  passkeyVerifier: passkeyVerifier.address,
  vaultWasm: Buffer.from(vault.wasmHash).toString("hex"),
};
writeFileSync(
  new URL("../deployment.json", import.meta.url),
  `${JSON.stringify(deployment, null, 2)}\n`,
);
for (const [name, value] of Object.entries(deployment)) {
  console.log(name.padEnd(16), /^C[A-Z2-7]{55}$/.test(value) ? explorer.contract(value) : value);
}
