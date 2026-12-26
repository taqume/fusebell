import { actionButton } from "./action.js";
import { openApproval } from "./approval.js";
import { addressLink, make, transactionLink } from "./dom.js";
import { amount, locale, say, type Message } from "./language.js";
import type { Vault, Waiting } from "./vault-live.js";

/** Lists the payments that wait in the visitor's vault and takes them back. */

const load = () => import("./vault-live.js");

const time = (at: Date) => at.toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });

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
    (send: (approval: ReturnType<typeof openApproval>) => Promise<string>, text: Message) =>
    async () => {
      const approval = openApproval();
      try {
        const hash = await send(approval);
        return [say(text), " ", transactionLink(hash)];
      } finally {
        approval.close();
        await showWaiting(vault, place, result);
      }
    };
  const all = actionButton(
    {
      label: "Cancel everything waiting",
      run: withBoth((approval) => cancelAll(vault, approval), "Everything that waited is cancelled."),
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
      make("p", {}, make("b", {}, say("{amount} test XLM", { amount: () => amount(Number(payment.amount) / 10_000_000) })), " ", say("to"), " ", addressLink(payment.to)),
      make("p", { className: "fine" }, say("One device can send it from {time}", { time: () => time(payment.readyAt) })),
      actionButton(
        {
          label: "Cancel it",
          run: withBoth((approval) => cancel(vault, payment, approval), "Cancelled. It can no longer be sent."),
        },
        result,
      ),
    ),
  );
  place.replaceChildren(
    make("h4", {}, say("Waiting payments")),
    waiting
      ? make("ul", {}, ...payments)
      : make(
          "p",
          { className: "problem" },
          say("The waiting payments could not be read, so there may be some. You can still cancel all of them."),
        ),
    make("div", { className: "buttons" }, ...(waiting ? [] : [again]), all),
    make("p", { className: "fine" }, say(explainAll(waiting))),
  );
}

function explainAll(waiting: Waiting | null): Message {
  return waiting?.incidentOpen
    ? "A package your vault watches has an open incident. Until it is closed, cancel one payment at a time."
    : "A cancellation needs both devices, so a thief with one of them cannot stop you.";
}
