import { actionButton } from "./action.js";
import { openApproval } from "./approval.js";
import { addressLink, make, transactionLink } from "./dom.js";
import type { Vault, Waiting } from "./vault-live.js";

/** Lists the payments that wait in the visitor's vault and takes them back. */

const load = () => import("./vault-live.js");

const amountOf = (units: bigint) => (Number(units) / 10_000_000).toLocaleString("en-US");
const time = (at: Date) => at.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/**
 * Shows the list in `place`. The outcome of its buttons goes to `result`. It never throws: a list
 * that cannot be read says so, because an empty one would look like an empty queue.
 */
export async function showWaiting(
  vault: Vault,
  place: HTMLElement,
  result: HTMLElement,
): Promise<void> {
  const { cancel, cancelAll, readWaiting } = await load();
  const waiting = await readWaiting(vault).catch(() => null);
  if (waiting?.payments.length === 0) {
    place.replaceChildren();
    return;
  }

  /** Both devices sign, so the approval window has to open within the click. */
  const withBoth =
    (send: (approval: ReturnType<typeof openApproval>) => Promise<string>, text: string) =>
    async () => {
      const approval = openApproval();
      try {
        const hash = await send(approval);
        return [text, transactionLink(hash)];
      } finally {
        approval.close();
        await showWaiting(vault, place, result);
      }
    };
  const all = actionButton(
    {
      label: "Cancel everything waiting",
      run: withBoth((approval) => cancelAll(vault, approval), "Everything that waited is cancelled. "),
    },
    result,
  );
  all.className = "plain-button";
  all.disabled = waiting?.incidentOpen ?? false;
  const again = actionButton(
    {
      label: "Read the list again",
      run: async () => {
        await showWaiting(vault, place, result);
        return [];
      },
    },
    result,
  );
  const payments = (waiting?.payments ?? []).map((payment) =>
    make(
      "li",
      {},
      make("p", {}, make("b", {}, `${amountOf(payment.amount)} test XLM`), " to ", addressLink(payment.to)),
      make("p", { className: "fine" }, `One device can send it from ${time(payment.readyAt)}`),
      actionButton(
        {
          label: "Cancel it",
          run: withBoth((approval) => cancel(vault, payment, approval), "Cancelled. It can no longer be sent. "),
        },
        result,
      ),
    ),
  );
  place.replaceChildren(
    make("h4", {}, "Waiting payments"),
    waiting
      ? make("ul", {}, ...payments)
      : make(
          "p",
          { className: "problem" },
          "The waiting payments could not be read, so there may be some. You can still cancel all of them.",
        ),
    make("div", { className: "buttons" }, ...(waiting ? [] : [again]), all),
    make("p", { className: "fine" }, explainAll(waiting)),
  );
}

function explainAll(waiting: Waiting | null): string {
  return waiting?.incidentOpen
    ? "A package your vault watches has an open incident. Stellar refuses to cancel everything at once until it is closed. You can still cancel one payment at a time."
    : "Each cancellation needs both devices. A thief with one of them can announce a payment, but cannot stop you from taking it back.";
}
