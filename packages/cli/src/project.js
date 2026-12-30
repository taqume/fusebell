import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { TESTNET, createServer } from "#core";
import { Keypair, StrKey } from "#stellar";

export const PROJECT_FILE = "fusebell.json";

/** Fusebell's own contracts on testnet. */
export const DEPLOYMENT = JSON.parse(
  readFileSync(new URL("../lib/deployment.json", import.meta.url), "utf8"),
);
export const DEFAULT_REGISTRY = DEPLOYMENT.registry;

/**
 * Reads `fusebell.json`:
 *   registry    contract address
 *   team        the team's Stellar account, owner of every record below
 *   packages    [{ name, rule: "own" | "dependency" }]
 *   watchers    accounts whose heartbeat `status` shows
 *   exceptions  young releases two members accepted, see gate.js
 *   accounts    { package: account } of teams this project knows, for `fusebell gate`
 *
 * A project that publishes nothing needs only `accounts`, and only for the gate.
 */
export function readProject({ needsTeam = true } = {}) {
  if (!existsSync(PROJECT_FILE)) {
    throw new Error(`No ${PROJECT_FILE} in this folder. Run "fusebell init" first`);
  }
  const project = JSON.parse(readFileSync(PROJECT_FILE, "utf8"));
  const accounts = project.accounts ?? {};
  for (const [name, account] of Object.entries(accounts)) {
    if (!StrKey.isValidEd25519PublicKey(account)) {
      throw new Error(`${PROJECT_FILE} names no valid account for ${name}`);
    }
  }
  if (!needsTeam && project.team === undefined) {
    return { registry: DEFAULT_REGISTRY, exceptions: [], ...project, accounts };
  }
  if (!StrKey.isValidContract(project.registry) || !StrKey.isValidEd25519PublicKey(project.team)) {
    throw new Error(`${PROJECT_FILE} needs a valid "registry" and "team" address`);
  }
  return { packages: [], watchers: [], exceptions: [], ...project };
}

export function writeProject(project) {
  writeFileSync(PROJECT_FILE, `${JSON.stringify(project, null, 2)}\n`);
}

/** The package a command is about. A project with one package need not name it. */
export function choosePackage(project, name) {
  const { packages } = project;
  const chosen = name ? packages.find((p) => p.name === name) : packages[0];
  if (!chosen || (!name && packages.length > 1)) {
    throw new Error(`Name one of these packages: ${packages.map((p) => p.name).join(", ")}`);
  }
  return chosen;
}

/** Only for tests and private RPC servers. The network itself is always testnet. */
export const network = { ...TESTNET, rpcUrl: process.env.FUSEBELL_RPC ?? TESTNET.rpcUrl };
export const server = createServer(network);

/**
 * Loads the caller's key. A secret on the command line would end up in the shell's history, so
 * the only sources are the environment and the Stellar CLI's own key store.
 */
export function loadKey() {
  const { FUSEBELL_SECRET: secret, FUSEBELL_IDENTITY: identity } = process.env;
  if (secret) return Keypair.fromSecret(secret.trim());
  if (!identity) {
    throw new Error(
      "No key. Set FUSEBELL_IDENTITY to a Stellar CLI identity, or FUSEBELL_SECRET to a secret key",
    );
  }
  const output = execFileSync("stellar", ["keys", "secret", identity], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return Keypair.fromSecret(output.trim());
}
