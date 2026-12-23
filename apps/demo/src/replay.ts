import recorded from "../data/recorded-run.json";
import type { AttackEvent, Step } from "./attack.js";
import { explain, get, make, transactionLink, wait } from "./dom.js";

/** The board and the list of steps below it. Both show a recorded or a live run alike. */

const START = { plain: 5_000, "plain-thief": 0, vault: 5_000, "vault-thief": 0, landlord: 0 };
type Account = keyof typeof START;

const STEPS: Record<
  Step,
  {
    title: string;
    text: string;
    look: "" | "good" | "bad";
    /** What the board says above a circuit from this step on. */
    outcome?: ["plain" | "guarded", string];
    moves?: Partial<Record<Account, number>>;
  }
> = {
  ready: {
    title: "The thief has the user's key",
    text: "Both accounts hold about 5,000 test XLM. A transfer of 3,000 is valid on each of them at this moment.",
    look: "",
  },
  claimed: {
    title: "A bot brings npm's signature",
    text: "The contract verifies npm's real signature on the hijacked axios 1.14.1. Until the time is up, anyone may disprove the claim with a publish record.",
    look: "good",
    outcome: ["guarded", "Bell rung: anyone new needs a second device"],
  },
  stolen: {
    title: "Without Fusebell, the money is gone",
    text: "The thief sends 3,000 to a new address.",
    look: "bad",
    outcome: ["plain", "3,000 stolen with one key"],
    moves: { plain: 2_000, "plain-thief": 3_000 },
  },
  refused: {
    title: "With Fusebell, the transfer is refused",
    text: "Same key, same amount, signed before the proof. The vault now wants the second device for anyone new.",
    look: "good",
    outcome: ["guarded", "Theft refused: no second device"],
  },
  rent: {
    title: "Rent still goes out",
    text: "The landlord is a saved recipient, so one device can pay 200.",
    look: "good",
    moves: { vault: 4_800, landlord: 200 },
  },
  settled: {
    title: "The bot is paid",
    text: "Nobody produced a publish record in time. The claim becomes an incident, and the bounty goes to the bot.",
    look: "good",
  },
};
const ORDER = Object.keys(STEPS) as Step[];

const RESULT = "The thief took 3,000 from the account without Fusebell and nothing from the vault.";

const board = get(".board");
const list = get("#steps");
const label = get("#run-label");
const note = get("#run-note");
const freshButton = get<HTMLButtonElement>("#fresh");
const againButton = get<HTMLButtonElement>("#again");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** Time a spark needs along its wire. */
const TRAVEL_MS = 700;
const day = new Date(recorded.events[0]!.at).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** A newer playback makes an older one stop. */
let playback = 0;

function setBalance(account: Account, amount: number): void {
  get(`[data-balance="${account}"]`).textContent = amount.toLocaleString("en-US");
}

function reset(title: string): void {
  board.dataset.steps = "";
  for (const circuit of ["plain", "guarded"]) get(`#${circuit}-outcome`).textContent = "";
  label.textContent = `${title}. Balances in test XLM, rounded`;
  for (const [account, amount] of Object.entries(START)) setBalance(account as Account, amount);
  list.replaceChildren(
    ...ORDER.map((step) => {
      const { title, text, look } = STEPS[step];
      const item = make("li", { className: look, hidden: true }, make("b", {}, title), text);
      item.dataset.step = step;
      return item;
    }),
  );
}

function show({ step, hash }: AttackEvent): void {
  const { title, outcome, moves = {} } = STEPS[step];
  board.dataset.steps += ` ${step}`;
  if (outcome) get(`#${outcome[0]}-outcome`).textContent = outcome[1];
  const item = get(`[data-step="${step}"]`);
  item.hidden = false;
  const link = transactionLink(hash);
  link.ariaLabel = `Transaction: ${title}`;
  item.append(" ", link);
  const own = playback;
  const move = () => {
    if (own !== playback) return;
    for (const [account, amount] of Object.entries(moves)) setBalance(account as Account, amount);
  };
  if (calm.matches) move();
  else setTimeout(move, TRAVEL_MS);
}

async function play(): Promise<void> {
  const own = ++playback;
  reset(`Recorded testnet run, ${day}`);
  // The three transfers happened in one ledger, so they are shown as one moment.
  const pauses: Partial<Record<Step, number>> = { ready: 400, claimed: 1_800, stolen: 2_000, settled: 2_400 };
  for (const step of ORDER) {
    if (!calm.matches && pauses[step]) await wait(pauses[step]);
    if (own !== playback) return;
    show(recorded.events.find((event) => event.step === step) as AttackEvent);
  }
  note.textContent = `${RESULT} A fresh run makes new accounts in your browser and takes about a minute. You need no wallet.`;
}

async function runFresh(): Promise<void> {
  const own = ++playback;
  freshButton.disabled = true;
  againButton.disabled = true;
  reset("Live on testnet");
  note.textContent = "Creating accounts, a vault and a bounty. This takes about half a minute.";
  try {
    const { runLiveAttack } = await import("./live.js");
    await runLiveAttack((event) => {
      if (own !== playback) return;
      show(event);
      if (event.step === "claimed") {
        note.textContent =
          "The claim is open. Anyone could disprove it now, so the bot waits 20 seconds for its money.";
      }
    });
    note.textContent = `Done. ${RESULT} Every step below links to its transaction.`;
  } catch (error) {
    note.textContent = `The live run stopped. ${explain(error)} The recording works without the network.`;
  } finally {
    freshButton.disabled = false;
    againButton.disabled = false;
  }
}

export function startReplay(): void {
  reset(`Recorded testnet run, ${day}`);
  freshButton.addEventListener("click", () => void runFresh());
  againButton.addEventListener("click", () => void play());
  const seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      if (playback === 0) void play();
    },
    { threshold: 0.4 },
  );
  seen.observe(board);
}
