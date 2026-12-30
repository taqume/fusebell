import { Address, Contract, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";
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

/** How the policy finds a queued payment. An `M...` address keeps its number. */
export function recipientId(recipient: string): Uint8Array {
  return hash(addressXdr(recipient));
}

/** A saved recipient. Exchanges share one address and tell customers apart by the number in `M...`. */
export function splitRecipient(recipient: string): { address: string; id: bigint | null } {
  if (!StrKey.isValidMed25519PublicKey(recipient)) return { address: recipient, id: null };
  // The key's 32 bytes, then the number's 8.
  const data = Uint8Array.from(StrKey.decodeMed25519PublicKey(recipient));
  const id = new DataView(data.buffer).getBigUint64(32);
  return { address: StrKey.encodeEd25519PublicKey(data.slice(0, 32)), id };
}

/** The other way round: what the policy stores, as one address. */
export function joinRecipient({ address, id }: { address: string; id?: bigint | null }): string {
  if (id == null) return address;
  const data = new Uint8Array(40);
  data.set(StrKey.decodeEd25519PublicKey(address));
  new DataView(data.buffer).setBigUint64(32, id);
  return StrKey.encodeMed25519PublicKey(data);
}

function recipientScVal(recipient: string): xdr.ScVal {
  const { address: base, id } = splitRecipient(recipient);
  return scvStruct({
    address: address(base),
    id: id === null ? xdr.ScVal.scvVoid() : nativeToScVal(id, { type: "u64" }),
  });
}

const packagesScVal = (packages: PackageRef[]) =>
  xdr.ScVal.scvVec(
    packages.map(({ name, owner }) =>
      scvStruct({ name: nativeToScVal(new TextEncoder().encode(name)), owner: address(owner) }),
    ),
  );

/** The settings an account gives the policy when it subscribes. */
export function settingsScVal(settings: VaultSettings): xdr.ScVal {
  return scvStruct({
    registry: address(settings.registry),
    packages: packagesScVal(settings.packages),
    token: address(settings.token),
    recipients: xdr.ScVal.scvVec(settings.recipients.map(recipientScVal)),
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

const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

/** Gives an existing OpenZeppelin smart account another device. */
export function addSigner(account: string, signer: SignerId, rule = MAIN_RULE): xdr.Operation {
  return new Contract(account).call("add_signer", u32(rule), signerScVal(signer));
}

/** Takes a device out of a rule. `readRules` shows the number the account gave it. */
export function removeSigner(account: string, signerId: number, rule = MAIN_RULE): xdr.Operation {
  return new Contract(account).call("remove_signer", u32(rule), u32(signerId));
}

/** Subscribes an existing OpenZeppelin smart account. It needs two signers by then. */
export function addPolicy(
  account: string,
  policy: string,
  settings: VaultSettings,
  rule = MAIN_RULE,
): xdr.Operation {
  return new Contract(account).call("add_policy", u32(rule), address(policy), settingsScVal(settings));
}

/** Takes a rule out of an OpenZeppelin smart account, but never `kept`, which carries the policy. */
export function removeRule(account: string, id: number, kept = MAIN_RULE): xdr.Operation {
  if (id === kept) throw new Error("The main rule carries the policy and has to stay");
  return new Contract(account).call("remove_context_rule", u32(id));
}

/** Takes back what `spender` may still withdraw from the account. */
export function withdrawAllowance(token: string, account: string, spender: string): xdr.Operation {
  return new Contract(token).call("approve", address(account), address(spender), i128(0n), u32(0));
}

export function transfer(
  token: string,
  payment: { from: string; to: string; amount: bigint },
): xdr.Operation {
  const { from, to, amount } = payment;
  return new Contract(token).call("transfer", address(from), address(to), i128(amount));
}

/** The policy takes orders only through the vault, which checks who signed. */
function callPolicy(
  vault: string,
  policy: string,
  fn: string,
  args: xdr.ScVal[],
  rule: number,
): xdr.Operation {
  return new Contract(vault).call(
    "execute",
    address(policy),
    xdr.ScVal.scvSymbol(fn),
    xdr.ScVal.scvVec([address(vault), u32(rule), ...args]),
  );
}

/** Announces a payment above the daily limit. One device is enough. */
export function queuePayment(
  vault: string,
  policy: string,
  payment: { to: string; amount: bigint },
  rule = MAIN_RULE,
): xdr.Operation {
  return callPolicy(vault, policy, "queue", [address(payment.to), i128(payment.amount)], rule);
}

/** Takes one announced payment back. One device is enough. */
export function cancelPayment(
  vault: string,
  policy: string,
  payment: { to: string; amount: bigint },
  rule = MAIN_RULE,
): xdr.Operation {
  return callPolicy(vault, policy, "cancel", [address(payment.to), i128(payment.amount)], rule);
}

/**
 * Unlocks the vault after every incident is closed, and voids every payment announced so far.
 * `incidents` is the sum of the watched records' counts that the owner saw. Another incident makes
 * the order worthless, so it cannot be signed in advance.
 */
export function renewVault(
  vault: string,
  policy: string,
  incidents: number,
  rule = MAIN_RULE,
): xdr.Operation {
  return callPolicy(vault, policy, "renew", [u32(incidents)], rule);
}

/** Makes the vault follow other packages, or the same ones in another registry. */
export function setPackages(
  vault: string,
  policy: string,
  watched: Pick<VaultSettings, "registry" | "packages">,
  rule = MAIN_RULE,
): xdr.Operation {
  const args = [address(watched.registry), packagesScVal(watched.packages)];
  return callPolicy(vault, policy, "set_packages", args, rule);
}

/** Lets one device pay this address from now on. */
export function saveRecipient(
  vault: string,
  policy: string,
  recipient: string,
  rule = MAIN_RULE,
): xdr.Operation {
  return callPolicy(vault, policy, "save_recipient", [address(recipient)], rule);
}

/** From now on, a payment to this address counts against the limit again. */
export function removeRecipient(
  vault: string,
  policy: string,
  recipient: string,
  rule = MAIN_RULE,
): xdr.Operation {
  return callPolicy(vault, policy, "remove_recipient", [address(recipient)], rule);
}

/** Changes what one device may send to new recipients in 24 hours. */
export function setLimit(
  vault: string,
  policy: string,
  dailyLimit: bigint,
  rule = MAIN_RULE,
): xdr.Operation {
  return callPolicy(vault, policy, "set_limit", [i128(dailyLimit)], rule);
}
