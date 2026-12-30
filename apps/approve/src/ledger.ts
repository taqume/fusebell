import { Refusal } from "./language.js";
import { expectTypes, readDevice, type Device } from "./order.js";
import { decodeEntry, entryKey, type Value } from "./xdr.js";

/** The only thing this page asks the network: the current ledger and one rule of the account. */

/** Named in the content security policy too, see `vercel.json`. */
const RPC = "https://soroban-testnet.stellar.org";
const TIMEOUT_MS = 10_000;
/** Ledgers close every five seconds. */
export const LEDGER_SECONDS = 5;
/** Ledgers a request may stay valid: an hour. A longer one could be kept for a worse day. */
const LONGEST = 3_600 / LEDGER_SECONDS;

export interface Rule {
  latestLedger: number;
  devices: Map<number, Device>;
}

/** Throws a `Refusal` if the network does not answer or the account has no such rule. */
export async function readRule(account: string, rule: number): Promise<Rule> {
  const { values, latestLedger } = await readEntries(account, "ContextRuleData", [rule]);
  const ids = expectTypes([fieldOf(values[0]!, "signer_ids")], ["vec"])[0].map(
    (id) => expectTypes([id], ["u32"])[0],
  );
  const signers = ids.length ? await readEntries(account, "SignerData", ids) : { values: [] };
  const devices = signers.values.map((value) =>
    readDevice(expectTypes([fieldOf(value, "signer")], ["vec"])[0]),
  );
  return { latestLedger, devices: new Map(ids.map((id, i) => [id, devices[i]!])) };
}

function fieldOf(value: Value, name: string): Value {
  const field = expectTypes([value], ["map"])[0][name];
  if (!field) throw new Refusal("The ledger gave an unexpected answer");
  return field;
}

async function readEntries(account: string, name: string, numbers: number[]) {
  const keys = numbers.map((number) => toBase64(entryKey(account, name, number)));
  const { entries, latestLedger } = await ask("getLedgerEntries", { keys });
  if (!Array.isArray(entries) || !Number.isSafeInteger(latestLedger)) {
    throw new Refusal("The ledger gave an unexpected answer");
  }
  const values = keys.map((key) => {
    const entry = entries.find((entry: { key?: unknown }) => entry?.key === key);
    if (!entry) throw new Refusal("The ledger does not know this rule of the account");
    return decodeEntry(fromBase64(String(entry.xdr)), account);
  });
  return { values, latestLedger: latestLedger as number };
}

async function ask(method: string, params: object): Promise<Record<string, unknown>> {
  try {
    const response = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const { result } = await response.json();
    if (result) return result;
  } catch {
    // No answer, or none that can be read. Both mean the same here.
  }
  throw new Refusal("Stellar testnet does not answer");
}

const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

/** Seconds in which the request can still be used. Refuses one that is too old or lives too long. */
export function secondsLeft(expirationLedger: number, latestLedger: number): number {
  const ledgers = expirationLedger - latestLedger;
  if (ledgers <= 0) throw new Refusal("The time for this request is over");
  if (ledgers > LONGEST) throw new Refusal("The request stays valid for more than an hour");
  return ledgers * LEDGER_SECONDS;
}
