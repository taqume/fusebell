import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk/base";
import type { Api, Server } from "@stellar/stellar-sdk/rpc";
import { readEntries, variant } from "./ledger-entries.js";
import { recipientId } from "./vault-calls.js";
import { MAIN_RULE } from "./vault.js";

/** Lists the payments that wait in a vault's queue. */

export interface QueuedPayment {
  to: string;
  amount: bigint;
  /** From then on, one device can send it. */
  readyAt: Date;
  /** From then on, it has to be announced again. */
  expiresAt: Date;
}

/** Seconds a payment may still go out once it is ready. */
const QUEUE_TIME = 3 * 86_400;
/** Events the RPC returns in one answer. */
const PAGE = 1_000;

/**
 * Reads every waiting payment that was announced in ledger `since` or later.
 *
 * The policy stores a payment under a hash of its recipient, so the names come from its events. An
 * event only says that a payment was announced. Whether it still waits is read from the ledger.
 * Throws if the RPC no longer keeps events back to `since`: the list would have gaps.
 */
export async function readQueue(
  server: Server,
  policy: string,
  vault: string,
  since: number,
): Promise<QueuedPayment[]> {
  const rule = [Address.fromString(vault).toScVal(), nativeToScVal(MAIN_RULE, { type: "u32" })];
  const announced = await readAnnouncements(server, policy, vault, since);
  const keys = announced.map(({ to, amount }) =>
    variant("Queued", ...rule, nativeToScVal(recipientId(to)), nativeToScVal(amount, { type: "i128" })),
  );
  const [settings, seen, ...queued] = (await readEntries(server, policy, [
    variant("Settings", ...rule),
    variant("Seen", ...rule),
    ...keys,
  ])) as [{ queue_delay: bigint } | undefined, { at: bigint } | undefined, ...(bigint | undefined)[]];
  if (!settings || !seen) throw new Error(`${vault} does not carry this policy`);

  return announced.flatMap((payment, i) => {
    const at = queued[i];
    // Paid and cancelled payments have no entry. A renewal leaves the older ones behind as void.
    if (at === undefined || at <= seen.at) return [];
    const ready = Number(at + settings.queue_delay);
    const expiresAt = new Date((ready + QUEUE_TIME) * 1_000);
    // The policy ignores an expired one, but it stays in the ledger.
    if (expiresAt.getTime() <= Date.now()) return [];
    return [{ ...payment, readyAt: new Date(ready * 1_000), expiresAt }];
  });
}

/** Every recipient and amount the vault announced, each pair once. */
async function readAnnouncements(
  server: Server,
  policy: string,
  vault: string,
  since: number,
): Promise<{ to: string; amount: bigint }[]> {
  const topics = [xdr.ScVal.scvSymbol("queued"), Address.fromString(vault).toScVal()];
  const filters: Api.EventFilter[] = [
    {
      type: "contract",
      contractIds: [policy],
      topics: [topics.map((topic) => topic.toXdr("base64"))],
    },
  ];
  const found = new Map<string, { to: string; amount: bigint }>();
  let page = await server.getEvents({ startLedger: since, filters, limit: PAGE });
  // One answer covers some of the ledgers only, and it may be empty although later ones have events.
  for (const end = page.latestLedger; ; ) {
    for (const { value } of page.events) {
      const event = scValToNative(value) as { rule_id: number; to: string; amount: bigint };
      const { rule_id, to, amount } = event;
      if (rule_id === MAIN_RULE) found.set(`${to} ${amount}`, { to, amount });
    }
    if (page.events.length < PAGE && ledgerOf(page.cursor) >= end) return [...found.values()];
    page = await server.getEvents({ cursor: page.cursor, filters, limit: PAGE });
  }
}

/** A cursor starts with the ledger, followed by 32 bits for the place in it. */
const ledgerOf = (cursor: string) => Number(BigInt(cursor.split("-", 1)[0]!) >> 32n);
