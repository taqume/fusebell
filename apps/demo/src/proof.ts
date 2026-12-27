import axios from "../data/axios-1.14.1.json";
import nx from "../data/nx-devkit-21.5.0.json";
import { explain, get, make, phone } from "./dom.js";
import { follow, say, write, type Message } from "./language.js";

/** The visitor edits npm's signature, and the contract on testnet answers. */

const PAUSE_MS = 500;
const field = get<HTMLTextAreaElement>("#signature");
const tiles = get("#tiles");
const section = get("#proof");
const answer = get("#proof-answer");
const verdict = get("#proof-answer .verdict");
const detail = get("#proof-answer .detail");

/** Only the answer to the latest question counts. */
let question = 0;
let timer = 0;

type State = "idle" | "asking" | "valid" | "refused" | "unknown";

function show(state: State, title: Message, text: Node | string = ""): void {
  answer.dataset.state = state;
  // The light stays as it was while the contract thinks.
  if (state !== "asking") section.dataset.scene = state === "refused" ? "broken" : "whole";
  write(verdict, title);
  detail.replaceChildren(text);
}

async function ask(): Promise<void> {
  const own = ++question;
  const signature = field.value.replace(/\s/g, "").toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(signature)) {
    show(
      "unknown",
      "This is not a signature yet",
      say("The contract takes 128 characters from 0 to 9 and a to f. This text has {count} characters.", {
        count: signature.length,
      }),
    );
    return;
  }
  show("asking", "Asking the contract");
  try {
    const { askContract } = await import("./live.js");
    const refusal = await askContract(signature);
    if (own !== question) return;
    if (refusal === null) {
      show("valid", "Accepted", say("npm signed exactly this file of axios 1.14.1."));
    } else {
      show("refused", "Refused", say("The contract's own words: {words}", { words: refusal }));
    }
  } catch (error) {
    if (own === question) show("unknown", "No answer", follow(() => explain(error)));
  }
}

/** One tile for each character. They are for the mouse, the text field is for everyone. */
function showTiles(): void {
  const text = field.value.replace(/\s/g, "").slice(0, axios.signature.length);
  tiles.replaceChildren(
    ...[...text].map((character, i) =>
      make("span", { className: character === axios.signature[i] ? "" : "changed" }, character),
    ),
  );
}

function askSoon(): void {
  question++;
  clearTimeout(timer);
  showTiles();
  // The wax cracks under the hand. The contract decides whether it breaks.
  answer.toggleAttribute("data-changed", field.value !== axios.signature);
  show("asking", "Asking the contract");
  timer = window.setTimeout(() => void ask(), PAUSE_MS);
}

function changeAt(at: number): void {
  const digits = "0123456789abcdef";
  const next = digits[(digits.indexOf(field.value[at] ?? "0") + 1) % digits.length]!;
  field.setRangeText(next, at, at + 1);
  askSoon();
}

/** Each press of the button changes another character. The step has no factor in common with 128. */
const STRIDE = 37;
let next = axios.signature.length >> 1;
/** A phone shows the first characters, large enough for a finger. These are never faded, see style.css. */
const ON_PHONE = 24;

export function startProof(): void {
  field.value = axios.signature;
  showTiles();
  write(get("#proof-file"), "Signed text: {text}", {
    text: `${axios.name}@${axios.version}:${axios.integrity}`,
  });
  field.addEventListener("input", askSoon);
  tiles.addEventListener("click", ({ target }) => {
    const at = [...tiles.children].indexOf(target as Element);
    if (at >= 0) changeAt(at);
  });
  get("#change").addEventListener("click", () => {
    changeAt(phone.matches ? next % ON_PHONE : next);
    next = (next + STRIDE) % axios.signature.length;
  });
  get("#restore").addEventListener("click", () => {
    field.value = axios.signature;
    askSoon();
  });
  // npm made this one too, but for @nx/devkit. The contract is asked about axios.
  get("#foreign").addEventListener("click", () => {
    field.value = nx.signature;
    askSoon();
  });
  const seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      if (question === 0) void ask();
    },
    { threshold: 0.3 },
  );
  seen.observe(tiles);
}
