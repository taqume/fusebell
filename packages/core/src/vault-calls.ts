import { Address, Contract, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";
import { addressXdr } from "./evidence.js";
import type { PackageRef } from "./registry-state.js";
import { MAIN_RULE, compareSigners, scvStruct, signerScVal, type SignerId } from "./vault.js";

/** Builds the arguments and calls of a vault that carries the Fusebell policy. */

export interface VaultSettings {
  registry: string;
  packages: PackageRef[];
  token: string;
  /** Addresses one device may pay at any time, even during an incident. */
  recipients: string[];
  /** What one device may send to other addresses per day. */
  dailyLimit: bigint;
  /** Seconds a larger payment has to wait. */
  queueDelay: number;
}

const address = (value: string) => Address.fromString(value).toScVal();
const i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });

/** How the policy remembers a recipient. An `M...` address keeps its number. */
export function recipientId(recipient: string): Uint8Array {
  return hash(addressXdr(recipient));
}

/** The settings an account gives the policy when it subscribes. */
export function settingsScVal(settings: VaultSettings): xdr.ScVal {
  const packages = settings.packages.map(({ name, owner }) =>
    scvStruct({ name: nativeToScVal(new TextEncoder().encode(name)), owner: address(owner) }),
  );
  return scvStruct({
    registry: address(settings.registry),
    packages: xdr.ScVal.scvVec(packages),
    token: address(settings.token),
    recipients: xdr.ScVal.scvVec(settings.recipients.map((r) => nativeToScVal(recipientId(r)))),
    daily_limit: i128(settings.dailyLimit),
    queue_delay: nativeToScVal(settings.queueDelay, { type: "u64" }),
  });
}

/** Constructor arguments of a vault with two or more signers and one policy. */
export function vaultArguments(vault: {
  signers: SignerId[];
  policy: string;
  settings: VaultSettings;
}): xdr.ScVal[] {
  const { signers, policy, settings } = vault;
  return [
    xdr.ScVal.scvVec([...signers].sort(compareSigners).map(signerScVal)),
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: address(policy), val: settingsScVal(settings) }),
    ]),
  ];
}

const rule = nativeToScVal(MAIN_RULE, { type: "u32" });

/** Gives an existing OpenZeppelin smart account another device. */
export function addSigner(account: string, signer: SignerId): xdr.Operation {
  return new Contract(account).call("add_signer", rule, signerScVal(signer));
}

/** Subscribes an existing OpenZeppelin smart account. It needs two signers by then. */
export function addPolicy(
  account: string,
  policy: string,
  settings: VaultSettings,
): xdr.Operation {
  return new Contract(account).call("add_policy", rule, address(policy), settingsScVal(settings));
}

/** Takes a rule out of an OpenZeppelin smart account, but never the one that carries the policy. */
export function removeRule(account: string, id: number): xdr.Operation {
  if (id === MAIN_RULE) throw new Error("The main rule carries the policy and has to stay");
  return new Contract(account).call("remove_context_rule", nativeToScVal(id, { type: "u32" }));
}

export function transfer(
  token: string,
  payment: { from: string; to: string; amount: bigint },
): xdr.Operation {
  const { from, to, amount } = payment;
  return new Contract(token).call("transfer", address(from), address(to), i128(amount));
}

/** The policy takes orders only through the vault, which checks who signed. */
function callPolicy(vault: string, policy: string, fn: string, args: xdr.ScVal[]): xdr.Operation {
  return new Contract(vault).call(
    "execute",
    address(policy),
    xdr.ScVal.scvSymbol(fn),
    xdr.ScVal.scvVec([address(vault), rule, ...args]),
  );
}

/** Announces a payment above the daily limit. The only order one device may give alone. */
export function queuePayment(
  vault: string,
  policy: string,
  payment: { to: string; amount: bigint },
): xdr.Operation {
  return callPolicy(vault, policy, "queue", [address(payment.to), i128(payment.amount)]);
}

/** Takes one announced payment back. Needs both devices. */
export function cancelPayment(
  vault: string,
  policy: string,
  payment: { to: string; amount: bigint },
): xdr.Operation {
  return callPolicy(vault, policy, "cancel", [address(payment.to), i128(payment.amount)]);
}

/** Unlocks the vault after every incident is closed, and voids every payment announced so far. */
export function renewVault(vault: string, policy: string): xdr.Operation {
  return callPolicy(vault, policy, "renew", []);
}

/** Lets one device pay this address from now on. */
export function saveRecipient(vault: string, policy: string, recipient: string): xdr.Operation {
  return callPolicy(vault, policy, "save_recipient", [address(recipient)]);
}
