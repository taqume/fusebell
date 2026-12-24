import evidence from "../../../docs/evidence.json";
import { openApproval, type NewPasskey } from "./approval.js";
import { addressLink, explain, get, make, transactionLink } from "./dom.js";
import type { Vault } from "./vault-live.js";

/** Guides through a vault with the visitor's own Freighter key and passkey. */

/** A healthy package of the main registry. The vault reads its record during every payment. */
const WATCHED = { name: "@stellar/stellar-sdk", owner: evidence.team };

const load = () => import("./vault-live.js");

let owner = "";
let passkey: NewPasskey | null = null;
let vault: Vault | null = null;

interface Action {
  label: string;
  /** Runs inside the click, so it may open a window. */
  run: () => Promise<(Node | string)[]>;
  done?: () => void;
}

const buttons: HTMLButtonElement[][] = [];

/** Fills in a line of the vault's account. */
function show(line: "first" | "second" | "limit" | "payment" | "balance", text: string): void {
  // A new element, so that a second payment is seen to arrive as well.
  const old = get(`#own-${line}`);
  const value = make(old.localName as "b" | "dd", { id: old.id, className: "known" }, text);
  old.replaceWith(value);
}

let balance = 0;

function showBalance(amount: number): void {
  balance = amount;
  show("balance", balance.toLocaleString("en-US"));
}

function unlock(step: number): void {
  for (const button of buttons[step] ?? []) button.disabled = false;
}

/** A finished vault keeps its two devices, so the steps before it are over. */
function lockBefore(step: number): void {
  for (const button of buttons.slice(0, step).flat()) button.disabled = true;
}

function addStep(title: string, text: string, actions: Action[]): void {
  const result = make("p", { className: "result" });
  result.setAttribute("role", "status");
  const row = actions.map(({ label, run, done }) => {
    const button = make("button", { type: "button", disabled: true }, label);
    button.addEventListener("click", async () => {
      const own = buttons.flat().filter((other) => !other.disabled);
      for (const other of own) other.disabled = true;
      result.className = "result";
      result.textContent = "Working. This can take half a minute.";
      try {
        result.replaceChildren(...(await run()));
        for (const other of own) other.disabled = false;
        done?.();
      } catch (error) {
        for (const other of own) other.disabled = false;
        result.className = "result problem";
        result.textContent = explain(error);
      }
    });
    return button;
  });
  buttons.push(row);
  get("#vault-steps").append(
    make(
      "li",
      {},
      make(
        "div",
        {},
        make("h3", {}, title),
        make("p", {}, text),
        make("div", { className: "buttons" }, ...row),
        result,
      ),
    ),
  );
}

export function startVault(): void {
  addStep(
    "Connect Freighter",
    "Your existing Stellar key becomes the first device. It only signs, no money leaves your account. Set Freighter to Test Net.",
    [
      {
        label: "Connect Freighter",
        run: async () => {
          owner = await (await load()).connectFreighter();
          show("first", "Freighter");
          return ["First device: ", addressLink(owner)];
        },
        done: () => unlock(1),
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
          show("second", "Passkey");
          return ["Second device: a passkey on the approval page."];
        },
        done: () => unlock(2),
      },
    ],
  );
  addStep(
    "Build the vault",
    "It holds 2,000 test XLM and watches @stellar/stellar-sdk. One device may send 100 a day to new recipients, and any amount to one saved recipient.",
    [
      {
        label: "Build vault",
        run: async () => {
          vault = await (await load()).buildVault(owner, passkey!, WATCHED);
          showBalance(2_000);
          show("limit", "100 a day");
          return ["Your vault: ", addressLink(vault.address)];
        },
        done: () => {
          lockBefore(3);
          unlock(3);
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
      show("payment", "Paid");
      return ["Paid 500 test XLM. ", transactionLink(hash)];
    } catch (error) {
      if ((error as Error).message.startsWith("The vault refuses")) show("payment", "Refused");
      throw error;
    } finally {
      approval?.close();
    }
  };
  addStep("Pay 500 test XLM", "500 is above the daily limit for new recipients, so they need both devices. The saved recipient does not.", [
    { label: "To the saved recipient, one device", run: pay(1, true) },
    { label: "To someone new, one device", run: pay(1, false) },
    { label: "To someone new, both devices", run: pay(2, false) },
  ]);
  unlock(0);
}
