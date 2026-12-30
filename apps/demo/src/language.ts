import { es } from "./locales/es.js";
import { tr, type Message } from "./locales/tr.js";

/**
 * Shows the page in three languages. English is written where it is used and is the key of its own
 * translations. A visitor may change the language at any time, so every translated text remembers
 * how it was made and is written again. Nothing reloads, because the keys of a vault may live only in this page.
 */

export type { Message };
export const LANGUAGES = ["en", "tr", "es"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Numbers follow the language. A function is asked again after each change, for example for a date. */
type Values = Record<string, string | number | (() => string)>;

const TRANSLATIONS: Record<Exclude<Language, "en">, Record<Message, string>> = { tr, es };
const LOCALES: Record<Language, string> = { en: "en-GB", tr: "tr-TR", es: "es-ES" };
const STORED = "language";
const ATTRIBUTES = ["aria-label", "alt", "title", "placeholder", "content"];

let language: Language = "en";
const texts = new WeakMap<Node, () => string>();
const attributes: { element: Element; name: string; message: Message }[] = [];
const listeners: (() => void)[] = [];

export const currentLanguage = () => language;
export const locale = () => LOCALES[language];
/** Four digits are grouped too, so that all amounts look alike. */
export const amount = (value: number) =>
  Math.round(value).toLocaleString(locale(), { useGrouping: "always" } as Intl.NumberFormatOptions);

const isMessage = (text: string): text is Message => Object.hasOwn(tr, text);
export const isLanguage = (value: string | null | undefined): value is Language =>
  LANGUAGES.includes(value as Language);

/** The text in the present language. It does not follow a later change. */
export function t(message: Message, values: Values = {}): string {
  return fill(language === "en" ? message : TRANSLATIONS[language][message], values);
}

function fill(text: string, values: Values): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name];
    if (typeof value === "function") return value();
    return typeof value === "number" ? amount(value) : (value ?? "");
  });
}

/** A text that is made again in each language. */
export function follow(read: () => string): Text {
  const node = document.createTextNode(read());
  texts.set(node, read);
  return node;
}

/** A text that follows the language. */
export const say = (message: Message, values?: Values): Text => follow(() => t(message, values));

/** Writes a text that follows the language into an element. */
export const write = (element: Element, message: Message, values?: Values) =>
  element.replaceChildren(say(message, values));

/** A failure that this page explains itself, in the visitor's language. */
export class Problem extends Error {
  constructor(
    readonly text: Message,
    readonly values: Values = {},
    /** Where the visitor can do something about it. */
    readonly link?: string,
  ) {
    super(fill(text, values));
  }
}

/** Runs after each change of the language, for what is not a text. */
export const onLanguage = (run: () => void) => void listeners.push(run);

export function setLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next;
  const nodes = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const read = texts.get(nodes.currentNode);
    if (read) nodes.currentNode.nodeValue = read();
  }
  for (const { element, name, message } of attributes) element.setAttribute(name, t(message));
  for (const run of listeners) run();
}

/** Remembers a visitor's own choice. A browser without storage forgets it. */
export function chooseLanguage(next: Language): void {
  try {
    localStorage.setItem(STORED, next);
  } catch {}
  setLanguage(next);
}

/** The address wins, then the visitor's own choice, then the browser's languages, then English. */
function firstLanguage(): Language {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORED);
  } catch {}
  const wanted = [
    new URLSearchParams(location.search).get("lang"),
    stored,
    ...navigator.languages.map((tag) => tag.slice(0, 2)),
  ];
  return wanted.find(isLanguage) ?? "en";
}

/** Finds the texts of index.html that have a translation. The other parts add their own. */
export function startLanguage(): void {
  const nodes = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    const [, before = "", raw = "", after = ""] = /^(\s*)([^]*?)(\s*)$/.exec(node.nodeValue ?? "") ?? [];
    const text = raw.replace(/\s+/g, " ");
    if (isMessage(text)) texts.set(node, () => `${before && " "}${t(text)}${after && " "}`);
  }
  for (const element of document.querySelectorAll(ATTRIBUTES.map((name) => `[${name}]`).join())) {
    for (const name of ATTRIBUTES) {
      const text = element.getAttribute(name)?.replace(/\s+/g, " ") ?? "";
      if (isMessage(text)) attributes.push({ element, name, message: text });
    }
  }
  setLanguage(firstLanguage());
}
