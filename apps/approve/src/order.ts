import { Refusal } from "./language.js";
import { withNumber, type AuthorizationRequest, type Value } from "./xdr.js";

/** Turns a decoded request into the few orders this page knows. Everything else is refused. */

/** SHA-256 of "Test SDF Network ; September 2015". */
const TESTNET_ID = "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472";
/** Test XLM as a contract. It has seven decimals. */
export const TEST_XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

/** A Stellar account that signs for itself, or a key that a verifier contract checks. */
export type Device =
  | { kind: "account"; address: string }
  | { kind: "key"; verifier: string; key: Uint8Array };

export interface WatchedPackage {
  name: string;
  owner: string;
}

export type Order =
  | { kind: "pay" | "queue" | "cancel"; to: string; amount: string }
  | { kind: "save" | "forget"; to: string }
  | { kind: "unlock"; incidents: number }
  | { kind: "limit"; amount: string }
  | { kind: "packages"; registry: string; packages: WatchedPackage[] }
  | { kind: "add"; device: Device }
  /** The request names a number. Which device it stands for is on the ledger. */
  | { kind: "remove"; signerId: number }
  | {
      kind: "subscribe";
      registry: string;
      packages: WatchedPackage[];
      recipients: string[];
      limit: string;
      delay: bigint;
    };

export interface Approval {
  order: Order;
  vault: string;
  expirationLedger: number;
}

export const hex = (data: Uint8Array) =>
  Array.from(data, (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * `policy` is the only contract the vault may be told to give orders to, and `rule` the one of the
 * account that the signature will name.
 */
export function readOrder(request: AuthorizationRequest, policy: string, rule: number): Approval {
  const { networkId, account: vault, expirationLedger, call } = request;
  if (hex(networkId) !== TESTNET_ID) throw new Refusal("This request is not for Stellar testnet");
  if (!vault.startsWith("C")) throw new Refusal("This request is not for a vault");
  const { contract, method, args } = call;
  const order =
    contract === TEST_XLM
      ? readPayment(method, args, vault)
      : contract === vault
        ? readAccountOrder(method, args, { vault, policy, rule })
        : null;
  if (!order) throw new Refusal("This page does not know this kind of request");
  return { order, vault, expirationLedger };
}

function readPayment(method: string, args: Value[], vault: string): Order | null {
  if (method !== "transfer") return null;
  const [from, to, amount] = expectTypes(args, ["address", "address", "i128"]);
  if (from !== vault) throw new Refusal("The payment does not come from this vault");
  return { kind: "pay", to, amount: positiveAmount(amount) };
}

interface Place {
  vault: string;
  policy: string;
  rule: number;
}

function readAccountOrder(method: string, args: Value[], place: Place): Order | null {
  const expectRule = (rule: number) => {
    if (rule !== place.rule) throw new Refusal("The order is for another rule of the account");
  };
  if (method === "execute") {
    const [target, name, list] = expectTypes(args, ["address", "symbol", "vec"]);
    if (target !== place.policy) throw new Refusal("The vault is told to call an unknown contract");
    const [account, rule] = expectTypes(list.slice(0, 2), ["address", "u32"]);
    if (account !== place.vault) throw new Refusal("The order is for another account");
    expectRule(rule);
    return readPolicyOrder(name, list.slice(2));
  }
  if (method === "add_signer") {
    const [rule, signer] = expectTypes(args, ["u32", "vec"]);
    expectRule(rule);
    return { kind: "add", device: readDevice(signer) };
  }
  if (method === "remove_signer") {
    const [rule, signerId] = expectTypes(args, ["u32", "u32"]);
    expectRule(rule);
    return { kind: "remove", signerId };
  }
  if (method === "add_policy") {
    const [rule, policy, settings] = expectTypes(args, ["u32", "address", "map"]);
    expectRule(rule);
    if (policy !== place.policy) throw new Refusal("The vault is told to call an unknown contract");
    return readSettings(settings);
  }
  return null;
}

function readPolicyOrder(name: string, args: Value[]): Order | null {
  switch (name) {
    case "renew": {
      const [incidents] = expectTypes(args, ["u32"]);
      return { kind: "unlock", incidents };
    }
    case "save_recipient":
    case "remove_recipient": {
      const [to] = expectTypes(args, ["address"]);
      return { kind: name === "save_recipient" ? "save" : "forget", to };
    }
    case "queue":
    case "cancel": {
      const [to, amount] = expectTypes(args, ["address", "i128"]);
      return { kind: name, to, amount: positiveAmount(amount) };
    }
    case "set_limit": {
      const [amount] = expectTypes(args, ["i128"]);
      return { kind: "limit", amount: limitOf(amount) };
    }
    case "set_packages": {
      const [registry, packages] = expectTypes(args, ["address", "vec"]);
      return { kind: "packages", registry, packages: packages.map(readPackage) };
    }
    default:
      return null;
  }
}

function readSettings(settings: Record<string, Value>): Order {
  const { registry, packages, token, recipients, daily_limit, queue_delay } = expectFields(settings, {
    registry: "address",
    packages: "vec",
    token: "address",
    recipients: "vec",
    daily_limit: "i128",
    queue_delay: "u64",
  });
  if (token !== TEST_XLM) throw new Refusal("This page knows no token but test XLM");
  return {
    kind: "subscribe",
    registry,
    packages: packages.map(readPackage),
    recipients: recipients.map(readRecipient),
    limit: limitOf(daily_limit),
    delay: queue_delay,
  };
}

/** How an OpenZeppelin account writes a signer. */
export function readDevice([kind, ...rest]: Value[]): Device {
  if (kind?.type === "symbol" && kind.value === "Delegated") {
    const [address] = expectTypes(rest, ["address"]);
    return { kind: "account", address };
  }
  if (kind?.type === "symbol" && kind.value === "External") {
    const [verifier, key] = expectTypes(rest, ["address", "bytes"]);
    return { kind: "key", verifier, key };
  }
  throw new Refusal("The request does not have the expected form");
}

function readPackage(value: Value): WatchedPackage {
  const [fields] = expectTypes([value], ["map"]);
  const { name, owner } = expectFields(fields, { name: "bytes", owner: "address" });
  const text = String.fromCharCode(...name);
  if (!/^[\x21-\x7e]{1,214}$/.test(text)) throw new Refusal("A name has forbidden characters");
  return { name: text, owner };
}

function readRecipient(value: Value): string {
  const [fields] = expectTypes([value], ["map"]);
  if (fields.id?.type === "u64") {
    const { address, id } = expectFields(fields, { address: "address", id: "u64" });
    if (!address.startsWith("G")) throw new Refusal("The request does not have the expected form");
    return withNumber(address, id);
  }
  return expectFields(fields, { address: "address", id: "void" }).address;
}

type Type = Value["type"];
type ValueOf<T extends Type> = Extract<Value, { type: T }>["value"];

export function expectTypes<const T extends readonly Type[]>(
  values: Value[],
  types: T,
): { -readonly [I in keyof T]: ValueOf<T[I]> } {
  if (values.length !== types.length || values.some(({ type }, i) => type !== types[i])) {
    throw new Refusal("The request does not have the expected form");
  }
  return values.map(({ value }) => value) as { -readonly [I in keyof T]: ValueOf<T[I]> };
}

/** Exactly these fields, so that nothing in the request stays unshown. */
export function expectFields<const T extends Record<string, Type>>(
  fields: Record<string, Value>,
  types: T,
): { [K in keyof T]: ValueOf<T[K]> } {
  const names = Object.keys(types);
  if (
    Object.keys(fields).length !== names.length ||
    names.some((name) => fields[name]?.type !== types[name])
  ) {
    throw new Refusal("The request does not have the expected form");
  }
  const entries = names.map((name) => [name, fields[name]!.value]);
  return Object.fromEntries(entries) as { [K in keyof T]: ValueOf<T[K]> };
}

function positiveAmount(units: bigint): string {
  if (units <= 0n) throw new Refusal("The amount is not positive");
  return formatAmount(units);
}

/** Zero is a limit too: every payment to someone new then needs both devices. */
function limitOf(units: bigint): string {
  if (units < 0n) throw new Refusal("The amount is not positive");
  return formatAmount(units);
}

/** Stays on one line. */
const GROUP = "\u202f";

/**
 * The same in every language. With local signs, 3.000 is three thousand to one reader and three to
 * another, and the site that asks could pick the reading.
 */
export function formatAmount(units: bigint): string {
  const digits = units.toString().padStart(8, "0");
  const whole = digits.slice(0, -7).replace(/\B(?=(\d{3})+$)/g, GROUP);
  return `${whole}.${digits.slice(-7).replace(/0{1,5}$/, "")}`;
}
