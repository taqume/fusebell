import { Address, scValToNative, xdr } from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { ANY_REST, readEvents, type Topic } from "./events.js";
import { readEntries, readInstance, variant } from "./ledger-entries.js";
import { scvStruct } from "./vault.js";

/** Finds who may withdraw an account's tokens without asking any of its devices. */

export interface Allowance {
  spender: string;
  amount: bigint;
  /** The last ledger in which it can be used. */
  until: number;
}

export interface Allowances {
  found: Allowance[];
  /**
   * The RPC's oldest ledger, about a week back. An allowance given before it cannot be found this
   * way, although it may be valid for half a year. Name further `spenders` that you know.
   */
  since: number;
}

/** Lists what the account allowed and what still counts. `token` is XLM or an asset of the network. */
export async function readAllowances(
  server: Server,
  token: string,
  account: string,
  spenders: string[] = [],
): Promise<Allowances> {
  const address = (value: string) => Address.fromString(value).toScVal();
  const { oldestLedger } = await server.getHealth();
  // The oldest one may be gone by the time the next request arrives.
  const since = oldestLedger + 10;
  // The network's own tokens name the asset after the spender, others do not.
  const approve: Topic[] = [xdr.ScVal.scvSymbol("approve"), address(account), ANY_REST];
  const events = await readEvents(server, token, [approve], since);
  const named = events.map(({ topic }) => scValToNative(topic[2]!) as string);
  const unique = [...new Set([...spenders, ...named])];
  const keys = unique.map((spender) =>
    variant("Allowance", scvStruct({ from: address(account), spender: address(spender) })),
  );
  const { temporary } = xdr.ContractDataDurability;
  const [values, instance] = await Promise.all([
    readEntries(server, token, keys, temporary),
    readInstance(server, token),
  ]);
  const latest = instance?.latestLedger ?? 0;
  const found = unique.flatMap((spender, i) => {
    const value = values[i] as { amount: bigint; live_until_ledger: number } | undefined;
    if (!value || value.amount <= 0n || value.live_until_ledger < latest) return [];
    return [{ spender, amount: value.amount, until: value.live_until_ledger }];
  });
  return { found, since };
}
