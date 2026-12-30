import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Address, Keypair, StrKey, hash, xdr } from "@stellar/stellar-sdk/base";
import { runCli } from "./world.js";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const read = (relative) => JSON.parse(readFileSync(path(relative), "utf8"));

/** The project of a wallet that installed the package and the Stellar SDK. */
function wallet(t, source) {
  const folder = mkdtempSync(join(tmpdir(), "fusebell-wallet-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, "node_modules/@stellar"), { recursive: true });
  symlinkSync(path(".."), join(folder, "node_modules/fusebell"));
  symlinkSync(path("../../../node_modules/@stellar/stellar-sdk"), join(folder, "node_modules/@stellar/stellar-sdk"));
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }');
  writeFileSync(join(folder, "wallet.ts"), source);
  return folder;
}

const WALLET = `
import {
  DeviceRefused, TESTNET, createServer, deployment, explainRefusal, previewPayment, readAccount, replaceSigner, subscribe,
  type Connection, type Preview, type VaultSigner,
} from "fusebell/core";
import type { Transaction } from "@stellar/stellar-sdk/base";

const server = createServer(TESTNET);
export async function join(account: string, source: string, first: VaultSigner, passkey: VaultSigner) {
  const connection: Connection = {
    server, networkPassphrase: TESTNET.networkPassphrase, account, source,
    send: async (transaction: Transaction) => { throw new Error(transaction.source); },
  };
  const { policy, registry, token } = deployment;
  const settings = { registry, token, packages: [], recipients: [], dailyLimit: 1n, queueDelay: 60 };
  await subscribe(connection, {
    deployment, settings, signers: [first], newSigner: passkey,
    review: ({ rules, allowances }) => ({ close: rules.length > 0, withdraw: allowances }),
  });
  const preview: Preview = await previewPayment(connection, { to: source, amount: 1n }, deployment);
  // @ts-expect-error an amount is a bigint
  await previewPayment(connection, { to: source, amount: 1 }, deployment);
  return [preview.devices, (await readAccount(server, { policy, account })).locked, replaceSigner, explainRefusal, DeviceRefused];
}
`;

test("a wallet gets the library with its types from the published package", (t) => {
  const cwd = wallet(t, WALLET);
  const tsc = createRequire(import.meta.url).resolve("typescript/package.json").replace("package.json", "bin/tsc");
  for (const [module, resolution] of [["nodenext", "nodenext"], ["esnext", "bundler"]]) {
    const { status, stdout } = spawnSync(
      process.execPath,
      [tsc, "--noEmit", "--strict", "--target", "es2023", "--module", module, "--moduleResolution", resolution,
        "--types", "", "--skipLibCheck", "wallet.ts"],
      { cwd, encoding: "utf8" },
    );
    assert.equal(status, 0, `${module}: ${stdout}`);
  }
});

test("the library brings the addresses and uses the wallet's own Stellar SDK", async () => {
  const library = await import("fusebell/core");
  assert.deepEqual(library.deployment, read("../../../deployment.json"));
  // A class of another copy would not be recognised.
  const operation = library.removeRule(library.deployment.policy, 3);
  assert.ok(operation instanceof xdr.Operation);
  const { files, exports, peerDependencies, peerDependenciesMeta } = read("../package.json");
  assert.ok(files.includes("lib"));
  assert.equal(exports["./core"].default, "./lib/library/index.js");
  // `npx fusebell` has to stay an installation without dependencies.
  assert.ok(Object.keys(peerDependencies).every((name) => peerDependenciesMeta[name].optional));
});

const key = Keypair.random();
const caller = { key: key.secret() };
const accounts = [{ address: key.publicKey() }];

test("fusebell verifier creates a verifier for one site", (t) => {
  const { passkeyVerifier } = read("../../../deployment.json");
  const scenario = { now: "2026-12-30T00:00:00Z", registry: passkeyVerifier, accounts };
  const { status, sent } = runCli(t, ["verifier", "wallet.example"], { ...caller, scenario });
  // The test's network refuses every transaction, so it ends with the first.
  assert.equal(status, 2);
  assert.equal(sent.length, 1);
  const { hostFunction } = sent[0].toEnvelope().v1.tx.operations[0].body.invokeHostFunctionOp;
  const { contractIdPreimage, executable, constructorArgs } = hostFunction.createContractV2;
  assert.equal(executable.type, "contractExecutableWasm");
  assert.deepEqual([...constructorArgs[0].bytes.toBytes()], [...hash(new TextEncoder().encode("wallet.example"))]);
  assert.equal(
    Address.fromScAddress(contractIdPreimage.fromAddress.address).toString(),
    StrKey.encodeEd25519PublicKey(key.rawPublicKey()),
  );
});

test("fusebell verifier takes nothing but the host of a site", (t) => {
  const scenario = { now: "2026-12-30T00:00:00Z", accounts };
  const refused = [
    ["https://wallet.example"],
    ["wallet.example/", "wallet.example"],
    ["wallet.example:8443", "wallet.example"],
    ["Wallet.example", "wallet.example"],
    ["user@wallet.example", "wallet.example"],
    ["wallet"],
    ["127.0.0.1"],
    [""],
  ];
  for (const [host, hint] of refused) {
    const { status, stderr, sent } = runCli(t, ["verifier", host], { ...caller, scenario });
    assert.equal(status, 2, host);
    assert.match(stderr, /is not a host name/, host);
    if (hint) assert.match(stderr, new RegExp(`Did you mean ${hint}\\?`));
    assert.equal(sent.length, 0);
  }
});
