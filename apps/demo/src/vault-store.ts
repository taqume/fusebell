import deployment from "../../../deployment.json";
import type { Keypair } from "@stellar/stellar-sdk/base";
import type { PackageRef } from "@fusebell/core";

/** The visitor's vault, and what the browser keeps of it. */

export type Device =
  | { kind: "account"; address: string; wallet: "varial" | "tab" }
  | {
      kind: "passkey";
      /** Bytes. DER, as the browser exports it. */
      publicKey: number[];
      credentialId: number[];
      name: string;
    };

/** Everything in here is public. The keys stay in Varial, in the passkeys or in this tab. */
export interface Vault {
  address: string;
  policy: string;
  devices: Device[];
  /** Recipient that one device may always pay. */
  saved: string;
  /** Recipient that the vault does not know. */
  someone: string;
  /** The package it follows, in a record made for this visitor. */
  watched: PackageRef;
  /** A ledger before it was created. Nothing can wait since before. */
  since: number;
  /** Whether the test money has arrived. */
  funded: boolean;
}

const STORED = "vault";

/** Secret keys that were made in this tab, by their address. They are never stored. */
export const tabKeys = new Map<string, Keypair>();

const canSign = (device: Device) =>
  device.kind === "passkey" || device.wallet === "varial" || tabKeys.has(device.address);

/** The devices that can sign here. The key of a closed tab cannot. */
export const usableDevices = ({ devices }: Vault) => devices.filter(canSign);

export function saveVault(vault: Vault): void {
  try {
    localStorage.setItem(STORED, JSON.stringify(vault));
  } catch {
    // A browser without storage forgets it.
  }
}

/** Null if there is none, or if it belongs to contracts that this site no longer uses. */
export function storedVault(): Vault | null {
  try {
    const vault = JSON.parse(localStorage.getItem(STORED) ?? "null") as Vault | null;
    return vault?.policy === deployment.policy && vault.devices.length ? vault : null;
  } catch {
    return null;
  }
}

export function forgetVault(): void {
  try {
    localStorage.removeItem(STORED);
  } catch {}
}
