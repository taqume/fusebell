import type { xdr } from "@stellar/stellar-sdk/base";
import type { Api, Server } from "@stellar/stellar-sdk/rpc";

/** Events the RPC returns in one answer. */
const PAGE = 1_000;

/**
 * Stands for all remaining topics. Two patterns of different length would ask the same, but the RPC
 * gives up on them for a token as busy as XLM.
 */
export const ANY_REST = "**";
export type Topic = xdr.ScVal | null | typeof ANY_REST;

/**
 * Every event of a contract since a ledger, oldest first. `topics` holds one or more patterns, in
 * which null stands for any value. Throws if the RPC no longer keeps events back to `since`.
 */
export async function readEvents(
  server: Server,
  contract: string,
  topics: Topic[][],
  since: number,
): Promise<Api.EventResponse[]> {
  const patterns = topics.map((pattern) => pattern.map(encodeTopic));
  const filters: Api.EventFilter[] = [{ type: "contract", contractIds: [contract], topics: patterns }];
  const found: Api.EventResponse[] = [];
  let page = await server.getEvents({ startLedger: since, filters, limit: PAGE });
  // One answer covers some of the ledgers only, and it may be empty although later ones have events.
  for (const end = page.latestLedger; ; ) {
    found.push(...page.events);
    if (page.events.length < PAGE && ledgerOf(page.cursor) >= end) return found;
    page = await server.getEvents({ cursor: page.cursor, filters, limit: PAGE });
  }
}

const encodeTopic = (topic: Topic) =>
  topic === ANY_REST ? topic : (topic?.toXdr("base64") ?? "*");

/** A cursor starts with the ledger, followed by 32 bits for the place in it. */
const ledgerOf = (cursor: string) => Number(BigInt(cursor.split("-", 1)[0]!) >> 32n);
