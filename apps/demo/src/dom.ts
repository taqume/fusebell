import { Problem, say, t, type Message } from "./language.js";

/** Finds an element that index.html is known to contain. */
export function get<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`index.html has no ${selector}`);
  return element;
}

type Child = Node | string;

/** Builds an element. Strings always go in as text, never as markup. */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

/** Rows of a term and its value. Messages follow the language, other terms are nodes. */
export function facts(rows: [Message | Node, Child][]): HTMLElement {
  return make(
    "dl",
    {},
    ...rows.map(([term, value]) => make("div", {}, make("dt", {}, term instanceof Node ? term : say(term)), make("dd", {}, value))),
  );
}

const EXPLORER = "https://stellar.expert/explorer/testnet";

export const transactionLink = (hash: string, text: Child = say("Transaction")) =>
  make("a", { href: `${EXPLORER}/tx/${hash}`, target: "_blank", rel: "noreferrer" }, text);

/** Links a contract or account. A long address is cut at the edge, its title shows all of it. */
export const addressLink = (address: string) =>
  make(
    "a",
    {
      href: `${EXPLORER}/${address.startsWith("C") ? "contract" : "account"}/${address}`,
      target: "_blank",
      rel: "noreferrer",
      className: "address",
      title: address,
    },
    address,
  );

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What went wrong, in words a visitor can act on. */
export function explain(error: unknown): string {
  if (error instanceof Problem) return t(error.text, error.values);
  // The Stellar SDK also throws the network's own answers, which are no errors but have a message.
  const { message } = (error ?? {}) as { message?: unknown };
  const text = typeof message === "string" ? message : String(error);
  // The parts of an older page are gone after an update of the site.
  if (/dynamically imported module|importing a module/i.test(text)) {
    return t("This page could not load its next part. Reload it and try again.");
  }
  if (/fetch|network ?error|load failed|timed? ?out/i.test(text)) {
    return t("Stellar's testnet does not answer right now. Try again in a minute.");
  }
  return text;
}

/** The layout for phones. style.css has the same width. */
export const phone = matchMedia("(max-width: 52rem)");
