/** Runs the real CLI in a folder of its own, against the npm and the ledger that a test describes. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TransactionBuilder } from "@stellar/stellar-sdk/base";
import { TESTNET } from "@fusebell/core";
import { DEFAULT_REGISTRY } from "../src/project.js";

const bin = fileURLToPath(new URL("../bin/fusebell.js", import.meta.url));
const world = new URL("fake-gate.js", import.meta.url).href;

/**
 * `files` maps paths to texts, or to values that become JSON. `scenario` is described in
 * `fake-gate.js`. `key` is the caller's secret. `cwd` runs it in a folder that exists already.
 */
export function runCli(t, args, { files = {}, scenario = {}, key, cwd } = {}) {
  const own = mkdtempSync(join(tmpdir(), "fusebell-cli-"));
  t.after(() => rmSync(own, { recursive: true, force: true }));
  const folder = cwd ?? own;
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  const log = join(own, "sent");
  // `npm test` hands this repository's npm settings on, and they would forbid every script.
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(npm_config_|FUSEBELL_)/i.test(name)),
  );
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", world, bin, ...args], {
    cwd: folder,
    encoding: "utf8",
    timeout: 30_000,
    env: {
      ...environment,
      FAKE_WORLD: JSON.stringify({ registry: DEFAULT_REGISTRY, packages: {}, log, ...scenario }),
      FUSEBELL_RPC: "https://rpc.example",
      ...(key && { FUSEBELL_SECRET: key }),
    },
  });
  return {
    status,
    stdout,
    stderr,
    /** A file as the command left it, or null. */
    read: (path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), "utf8") : null),
    /** Transactions that the command wanted the network to simulate or to include. */
    sent: existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((text) => TransactionBuilder.fromXDR(text, TESTNET.networkPassphrase))
      : [],
  };
}

/** A lock file of npm with these releases, each `name@version`. */
export const npmLock = (...releases) => ({
  lockfileVersion: 3,
  packages: Object.fromEntries(
    releases.map((id) => {
      const [name, version] = id.split("@");
      const resolved = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
      return [`node_modules/${name}`, { version, integrity: `sha512-${version}`, resolved }];
    }),
  ),
});
