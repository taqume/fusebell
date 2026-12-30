import { actionButton, type Show } from "./action.js";
import type { Approve } from "./approval.js";
import { addressLink, make, transactionLink } from "./dom.js";
import { amount, locale, say, type Message } from "./language.js";
import type { Waiting } from "./vault-live.js";
import type { Vault } from "./vault-store.js";

/** Lists the payments that wait in the visitor's vault and takes them back. */

const load = () => import("./vault-live.js");

const time = (at: Date) => at.toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });

/** Opens the approval windows that so many devices need. */
type WithDevices = <T>(count: number, display: Show, run: (approve: Approve) => Promise<T>) => Promise<T>;

/**
 * Shows the list in `place`. The outcome of its buttons goes to `result`. It never throws: a list
 * that cannot be read says so, because an empty one would look like an empty queue.
 */
export async function showWaiting(
  vault: Vault,
  place: HTMLElement,
  result: HTMLElement,
  withDevices: WithDevices,
): Promise<void> {
  const { cancel, cancelAll, readWaiting } = await load();
  const waiting = await readWaiting(vault).catch(() => null);
  if (waiting?.payments.length === 0) {
    place.replaceChildren();
    return;
  }

  const again = () => showWaiting(vault, place, result, withDevices);
  const takeBack =
    (count: 1 | 2, send: (approve: Approve) => Promise<string>, text: Message) => async (display: Show) => {
      try {
        const hash = await withDevices(count, display, send);
        return [say(text), " ", transactionLink(hash)];
      } finally {
        await again();
      }
    };
  const all = actionButton(
    {
      label: "Cancel everything waiting",
      run: takeBack(2, (approve) => cancelAll(vault, approve), "Everything that waited is cancelled."),
    },
    result,
  );
  all.className = "plain-button";
  all.disabled = waiting?.incidentOpen ?? false;
  const reread = actionButton(
    {
      label: "Read the list again",
      run: async () => {
        await again();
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
          run: takeBack(1, (approve) => cancel(vault, payment, approve), "Cancelled. It can no longer be sent."),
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
    make("div", { className: "buttons" }, ...(waiting ? [] : [reread]), all),
    make("p", { className: "fine" }, say(explainAll(waiting))),
  );
}

function explainAll(waiting: Waiting | null): Message {
  return waiting?.incidentOpen
    ? "A package your vault watches has an open incident. Until it is closed, cancel one payment at a time."
    : "One device is enough to cancel a payment, also after the other one was stolen. Cancelling everything takes both.";
}
