import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { readEvents } from "./events.js";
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
  ruleId = MAIN_RULE,
): Promise<QueuedPayment[]> {
  const rule = [Address.fromString(vault).toScVal(), nativeToScVal(ruleId, { type: "u32" })];
  const announced = await readAnnouncements(server, policy, vault, since, ruleId);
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
  rule: number,
): Promise<{ to: string; amount: bigint }[]> {
  const topics = [xdr.ScVal.scvSymbol("queued"), Address.fromString(vault).toScVal()];
  const found = new Map<string, { to: string; amount: bigint }>();
  for (const { value } of await readEvents(server, policy, [topics], since)) {
    const { rule_id, to, amount } = scValToNative(value) as { rule_id: number; to: string; amount: bigint };
    if (rule_id === rule) found.set(`${to} ${amount}`, { to, amount });
  }
  return [...found.values()];
}
