import { t } from "./language.js";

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

export function facts(rows: [string, Child][]): HTMLElement {
  return make(
    "dl",
    {},
    ...rows.map(([term, value]) => make("div", {}, make("dt", {}, term), make("dd", {}, value))),
  );
}

const EXPLORER = "https://stellar.expert/explorer/testnet";

export const transactionLink = (hash: string, text: Child = "Transaction") =>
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

/** `1 incident`, `2 incidents`. */
export const count = (amount: number, noun: string) =>
  `${amount} ${noun}${amount === 1 ? "" : "s"}`;

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What went wrong, in words a visitor can act on. */
export function explain(error: unknown): string {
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
