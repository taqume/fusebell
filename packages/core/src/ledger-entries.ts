import { Address, scValToNative, xdr } from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { toHex } from "./bytes.js";

/** Reads what a contract stored, without calling it. */

/** Keys the RPC accepts in one request. */
const MAX_KEYS = 200;

/** A storage key that a contract declares as an enum. */
export const variant = (name: string, ...values: xdr.ScVal[]) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...values]);

export function contractDataKey(
  contract: string,
  key: xdr.ScVal,
  durability = xdr.ContractDataDurability.persistent,
): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contract).toScAddress(),
      key,
      durability,
    }),
  );
}

/** Reads contract data entries. The result has the order of `keys`, with undefined for gaps. */
export async function readEntries(
  server: Server,
  contract: string,
  keys: xdr.ScVal[],
  durability = xdr.ContractDataDurability.persistent,
): Promise<unknown[]> {
  const found = new Map<string, unknown>();
  for (let at = 0; at < keys.length; at += MAX_KEYS) {
    const wanted = keys.slice(at, at + MAX_KEYS).map((key) => contractDataKey(contract, key, durability));
    const { entries } = await server.getLedgerEntries(...wanted);
    for (const { val } of entries) {
      if (val.type !== "contractData") continue;
      found.set(toHex(val.contractData.key.toXdr()), scValToNative(val.contractData.val));
    }
  }
  return keys.map((key) => found.get(toHex(key.toXdr())));
}

/** What a contract keeps in its instance under keys without values, such as `Config`. */
export interface Instance {
  get(name: string): unknown;
  latestLedger: number;
}

async function findInstance(server: Server, contract: string) {
  const key = contractDataKey(contract, xdr.ScVal.scvLedgerKeyContractInstance());
  const { entries, latestLedger } = await server.getLedgerEntries(key);
  const entry = entries[0]?.val;
  const value = entry?.type === "contractData" ? entry.contractData.val : null;
  return value?.type === "scvContractInstance" ? { value, latestLedger } : null;
}

/** The hash of the code a contract runs, or null if there is no such contract. */
export async function readWasmHash(server: Server, contract: string): Promise<Uint8Array | null> {
  const executable = (await findInstance(server, contract))?.value.instance.executable;
  if (executable?.type !== "contractExecutableWasm") return null;
  return executable.wasmHash.toBytes();
}

/** Returns null if there is no such contract. */
export async function readInstance(server: Server, contract: string): Promise<Instance | null> {
  const found = await findInstance(server, contract);
  if (!found) return null;
  const { value, latestLedger } = found;
  const stored = new Map(
    value.instance.storage?.map(({ key, val }) => [String(scValToNative(key)), val]),
  );
  return {
    latestLedger,
    get(name) {
      const found = stored.get(name);
      return found && scValToNative(found);
    },
  };
}
