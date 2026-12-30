import { Refusal } from "./language.js";
import { type AuthorizationRequest, type Value } from "./xdr.js";

/** Turns a decoded request into the few orders this page knows. Everything else is refused. */

/** SHA-256 of "Test SDF Network ; September 2015". */
const TESTNET_ID = "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472";
/** Test XLM as a contract. It has seven decimals. */
export const TEST_XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

export type Order =
  | { kind: "pay" | "queue" | "cancel"; to: string; amount: string }
  | { kind: "save"; to: string }
  | { kind: "unlock"; incidents: number };

export interface Approval {
  order: Order;
  vault: string;
  expirationLedger: number;
}

const hex = (data: Uint8Array) =>
  Array.from(data, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** `policy` is the only contract the vault may be told to give orders to. */
export function readOrder(request: AuthorizationRequest, policy: string): Approval {
  const { networkId, account: vault, expirationLedger, call } = request;
  if (hex(networkId) !== TESTNET_ID) throw new Refusal("This request is not for Stellar testnet");
  if (!vault.startsWith("C")) throw new Refusal("This request is not for a vault");
  return { order: orderOf(call.contract, call.method, call.args, vault, policy), vault, expirationLedger };
}

function orderOf(
  contract: string,
  method: string,
  args: Value[],
  vault: string,
  policy: string,
): Order {
  if (contract === TEST_XLM && method === "transfer") {
    const [from, to, amount] = expectTypes(args, ["address", "address", "i128"]);
    if (from !== vault) throw new Refusal("The payment does not come from this vault");
    return { kind: "pay", to: to as string, amount: formatAmount(amount as bigint) };
  }
  if (contract === vault && method === "execute") {
    const [target, name, list] = expectTypes(args, ["address", "symbol", "vec"]);
    if (target !== policy) throw new Refusal("The vault is told to call an unknown contract");
    const [account, rule] = expectTypes((list as Value[]).slice(0, 2), ["address", "u32"]);
    if (account !== vault || rule !== 0) throw new Refusal("The order is for another account");
    const rest = (list as Value[]).slice(2);
    if (name === "renew") {
      const [incidents] = expectTypes(rest, ["u32"]);
      return { kind: "unlock", incidents: incidents as number };
    }
    if (name === "save_recipient") {
      const [to] = expectTypes(rest, ["address"]);
      return { kind: "save", to: to as string };
    }
    if (name === "queue" || name === "cancel") {
      const [to, amount] = expectTypes(rest, ["address", "i128"]);
      return { kind: name, to: to as string, amount: formatAmount(amount as bigint) };
    }
  }
  throw new Refusal("This page does not know this kind of request");
}

function expectTypes(values: Value[], types: Value["type"][]): Value["value"][] {
  if (values.length !== types.length || values.some(({ type }, i) => type !== types[i])) {
    throw new Refusal("The request does not have the expected form");
  }
  return values.map(({ value }) => value);
}

export function formatAmount(units: bigint): string {
  if (units <= 0n) throw new Refusal("The amount is not positive");
  const digits = units.toString().padStart(8, "0");
  const whole = digits.slice(0, -7).replace(/\B(?=(\d{3})+$)/g, ",");
  const fraction = digits.slice(-7).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}
