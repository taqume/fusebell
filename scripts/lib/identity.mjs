// The project's own testnet keys. They are Stellar CLI identities and never enter the repository.
import { execFileSync } from "node:child_process";
import { Keypair } from "@stellar/stellar-sdk/base";

export const MEMBERS = ["fusebell-member-1", "fusebell-member-2", "fusebell-member-3"];
export const WATCHERS = ["fusebell-watcher-1", "fusebell-watcher-2"];

export function loadIdentity(name) {
  try {
    const secret = execFileSync("stellar", ["keys", "secret", name], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return Keypair.fromSecret(secret.trim());
  } catch {
    throw new Error(`No Stellar CLI identity ${name}. Create it: stellar keys generate ${name}`);
  }
}
