import type { AttackResult } from "./attack.js";
import { explain, get, transactionLink } from "./dom.js";
import { follow, write, type Message } from "./language.js";

/** After a fresh run, its visitor may try to steal with the key of that run. */

const dialog = get<HTMLDialogElement>("#own-theft");
const to = get<HTMLInputElement>("#theft-to");
const sum = get<HTMLInputElement>("#theft-sum");
const answer = get("#theft-answer");
const buttons = [...dialog.querySelectorAll<HTMLButtonElement>("form .buttons button")];

const START: Message = "The answer comes from the contracts on testnet.";
let run: AttackResult;

export function openTheft(own: AttackResult): void {
  if (own !== run) {
    run = own;
    to.value = own.thief;
    sum.value = "3000";
    delete answer.dataset.state;
    write(answer, START);
  }
  dialog.showModal();
}

async function send(recipient: string, amount: string): Promise<void> {
  for (const button of buttons) button.disabled = true;
  delete answer.dataset.state;
  write(answer, "Asking the vault");
  try {
    const { tryToSteal } = await import("./live.js");
    const result = await tryToSteal(run, recipient, amount);
    const hash = "paid" in result ? result.paid : result.hash;
    answer.dataset.state = "paid" in result ? "paid" : "refused";
    if ("paid" in result) {
      write(answer, "Paid. A saved recipient needs only one device.");
    } else if (hash) {
      write(answer, "Refused on the ledger: {refusal}.", { refusal: result.refusal });
    } else {
      write(answer, "Refused before sending: {refusal}. This key alone pays nobody new.", { refusal: result.refusal });
    }
    if (hash) answer.append(" ", transactionLink(hash));
  } catch (error) {
    answer.dataset.state = "problem";
    answer.replaceChildren(follow(() => explain(error)));
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

export function startTheft(): void {
  dialog.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    void send(to.value, sum.value);
  });
  get("#theft-rent").addEventListener("click", () => void send(run.landlord, "200"));
  get("#theft-close").addEventListener("click", () => dialog.close());
}
