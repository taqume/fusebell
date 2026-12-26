import axios from "../data/axios-1.14.1.json";
import nx from "../data/nx-devkit-21.5.0.json";
import { explain, get, make } from "./dom.js";

/** The visitor edits npm's signature, and the contract on testnet answers. */

const PAUSE_MS = 500;
const field = get<HTMLTextAreaElement>("#signature");
const tiles = get("#tiles");
const answer = get("#proof-answer");
const verdict = get("#proof-answer .verdict");
const detail = get("#proof-answer .detail");

/** Only the answer to the latest question counts. */
let question = 0;
let timer = 0;

type State = "idle" | "asking" | "valid" | "refused" | "unknown";

function show(state: State, title: string, text = ""): void {
  answer.dataset.state = state;
  verdict.textContent = title;
  detail.textContent = text;
}

async function ask(): Promise<void> {
  const own = ++question;
  const signature = field.value.replace(/\s/g, "").toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(signature)) {
    show(
      "unknown",
      "This is not a signature yet",
      `The contract takes 128 characters from 0 to 9 and a to f. This text has ${signature.length} characters.`,
    );
    return;
  }
  show("asking", "Asking the contract on testnet");
  try {
    const { askContract } = await import("./live.js");
    const refusal = await askContract(signature);
    if (own !== question) return;
    if (refusal === null) {
      show("valid", "The contract accepts it", "npm signed exactly this file of axios 1.14.1.");
    } else {
      show("refused", "The contract refuses it", `Its own words: ${refusal}`);
    }
  } catch (error) {
    if (own === question) show("unknown", "No answer", explain(error));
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

export function startProof(): void {
  field.value = axios.signature;
  showTiles();
  get("#proof-file").textContent =
    `Signed text: ${axios.name}@${axios.version}:${axios.integrity}`;
  field.addEventListener("input", askSoon);
  tiles.addEventListener("click", ({ target }) => {
    const at = [...tiles.children].indexOf(target as Element);
    if (at >= 0) changeAt(at);
  });
  get("#change").addEventListener("click", () => {
    changeAt(next);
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
