import axios from "../data/axios-1.14.1.json";
import { explain, get } from "./dom.js";

/** The visitor edits npm's signature, and the contract on testnet answers. */

const PAUSE_MS = 500;
const field = get<HTMLTextAreaElement>("#signature");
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

function askSoon(): void {
  question++;
  clearTimeout(timer);
  timer = window.setTimeout(() => void ask(), PAUSE_MS);
}

/** Replaces the character in the middle by the next one, so every click changes something. */
function changeOneCharacter(): void {
  const digits = "0123456789abcdef";
  const at = field.value.length >> 1;
  const next = digits[(digits.indexOf(field.value[at] ?? "0") + 1) % digits.length]!;
  field.setRangeText(next, at, at + 1);
  field.focus();
  field.setSelectionRange(at, at + 1);
  askSoon();
}

export function startProof(): void {
  field.value = axios.signature;
  get("#proof-file").textContent =
    `Signed text: ${axios.name}@${axios.version}:${axios.integrity}`;
  field.addEventListener("input", askSoon);
  get("#change").addEventListener("click", changeOneCharacter);
  get("#restore").addEventListener("click", () => {
    field.value = axios.signature;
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
  seen.observe(field);
}
