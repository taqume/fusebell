import evidence from "../../../docs/evidence.json";
import { actionButton, type Action } from "./action.js";
import { openApproval, type NewPasskey } from "./approval.js";
import { addressLink, get, make, transactionLink } from "./dom.js";
import { amount, follow, say, type Message } from "./language.js";
import type { Vault } from "./vault-live.js";
import { showWaiting } from "./waiting.js";

/** Guides through a vault with the visitor's own Varial key and passkey. */

/** A healthy package of the main registry. The vault reads its record during every payment. */
const WATCHED = { name: "@stellar/stellar-sdk", owner: evidence.team };

const load = () => import("./vault-live.js");

let owner = "";
let passkey: NewPasskey | null = null;
let vault: Vault | null = null;

const buttons: HTMLButtonElement[][] = [];

/** Fills in a line of the vault's account. */
function show(line: "first" | "second" | "limit" | "payment" | "balance", text: Node): void {
  // A new element, so that a second payment is seen to arrive as well.
  const old = get(`#own-${line}`);
  const value = make(old.localName as "b" | "dd", { id: old.id, className: "known" }, text);
  old.replaceWith(value);
}

let balance = 0;

function showBalance(value: number): void {
  balance = value;
  show("balance", follow(() => amount(value)));
}

function unlock(step: number): void {
  for (const button of buttons[step] ?? []) button.disabled = false;
}

const steps: HTMLElement[] = [];

/** Opens one step and closes the others. What came out of a finished one stays readable. */
function openStep(step: number): void {
  for (const [i, item] of steps.entries()) {
    item.toggleAttribute("data-open", i === step);
    item.querySelector("h4 button")!.ariaExpanded = String(i === step);
  }
}

/** The step is done, and its outcome is what the next one needs. */
function goOn(step: number): void {
  steps[step - 1]!.toggleAttribute("data-done", true);
  unlock(step);
  openStep(step);
}

/** A finished vault keeps its two devices, so the steps before it are over. */
function lockBefore(step: number): void {
  for (const button of buttons.slice(0, step).flat()) button.disabled = true;
}

/** Returns the line that shows the outcome of the step's buttons. */
function addStep(title: Message, text: Message, actions: Action[], ...below: Node[]): HTMLElement {
  const result = make("p", { className: "result", tabIndex: -1 });
  result.setAttribute("role", "status");
  const row = actions.map((action) => actionButton(action, result));
  for (const button of row) button.disabled = true;
  buttons.push(row);
  const own = steps.length;
  const heading = make("button", { type: "button", className: "step-title" }, say(title));
  heading.addEventListener("click", () => openStep(own));
  const item = make(
    "li",
    {},
    make("h4", {}, heading),
    make(
      "div",
      { className: "fold" },
      make("div", {}, make("p", {}, say(text)), make("div", { className: "buttons" }, ...row)),
    ),
    result,
    ...below,
  );
  steps.push(item);
  get("#vault-steps").append(item);
  return result;
}

export function startVault(): void {
  addStep(
    "Connect Varial",
    "Your Stellar key becomes the first device. It only signs, so none of your money moves. Set Varial to Test Net.",
    [
      {
        label: "Connect Varial",
        run: async () => {
          owner = await (await load()).connectVarial();
          show("first", document.createTextNode("Varial"));
          return [say("First device:"), " ", addressLink(owner)];
        },
        done: () => goOn(1),
      },
    ],
  );
  addStep(
    "Create the second device",
    "A separate page opens and asks for your fingerprint, face or security key.",
    [
      {
        label: "Create passkey",
        run: async () => {
          passkey = await openApproval().create();
          show("second", say("Passkey"));
          return [say("Second device: a passkey on the approval page.")];
        },
        done: () => goOn(2),
      },
    ],
  );
  addStep(
    "Build the vault",
    "It holds 2,000 test XLM and watches @stellar/stellar-sdk. One device may send 100 a day to someone new.",
    [
      {
        label: "Build vault",
        run: async () => {
          vault = await (await load()).buildVault(owner, passkey!, WATCHED);
          showBalance(2_000);
          show("limit", say("100 a day"));
          return [say("Your vault:"), " ", addressLink(vault.address)];
        },
        done: () => {
          lockBefore(3);
          goOn(3);
          unlock(4);
        },
      },
    ],
  );
  const pay = (devices: 1 | 2, saved: boolean) => async () => {
    const approval = devices === 2 ? openApproval() : undefined;
    try {
      const live = await load();
      const to = saved ? vault!.saved : await live.newRecipient();
      const hash = await live.pay(vault!, to, approval);
      showBalance(balance - 500);
      show("payment", say("Paid"));
      return [say("Paid 500 test XLM."), " ", transactionLink(hash)];
    } catch (error) {
      if ((error as Error).message.startsWith("The vault refuses")) show("payment", say("Refused"));
      throw error;
    } finally {
      approval?.close();
    }
  };
  addStep("Pay 500 test XLM", "This is above the daily limit, so someone new needs both devices. A saved recipient needs one.", [
    { label: "To the saved recipient, one device", run: pay(1, true) },
    { label: "To someone new, one device", run: pay(1, false) },
    { label: "To someone new, both devices", run: pay(2, false) },
  ]);
  const waiting = make("div", { className: "waiting-payments" });
  const result = addStep(
    "Announce a larger payment",
    "One device may announce 500 to someone new. It waits 24 hours, so the owner can take it back.",
    [
      {
        label: "Announce 500, one device",
        run: async () => {
          const live = await load();
          const hash = await live.queue(vault!, await live.newRecipient());
          await showWaiting(vault!, waiting, result);
          return [say("Announced. Nothing is paid yet."), " ", transactionLink(hash)];
        },
      },
    ],
    waiting,
  );
  unlock(0);
  openStep(0);
}
