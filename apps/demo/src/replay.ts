import recorded from "../data/recorded-run.json";
import type { AttackEvent, Step } from "./attack.js";
import { explain, get, make, transactionLink, wait } from "./dom.js";

/** The board and the story beside it. Both show a recorded or a live run alike. */

const START = { plain: 5_000, vault: 5_000 };
type Account = keyof typeof START;

/** The lines of the two accounts before anything has happened. */
const LINES = {
  "plain-warning": "None",
  "plain-devices": "One device",
  "plain-theft": "Not sent yet",
  "guarded-warning": "None yet",
  "guarded-devices": "One device",
  "guarded-theft": "Not sent yet",
  "guarded-rent": "Not sent yet",
};
type Line = keyof typeof LINES;

const STEPS: Record<
  Step,
  {
    title: string;
    text: string;
    /** What the accounts say from this step on. */
    lines?: Partial<Record<Line, string>>;
    moves?: Partial<Record<Account, number>>;
  }
> = {
  ready: {
    title: "The thief has the user's key",
    text: "Both accounts hold about 5,000 test XLM. A transfer of 3,000 is valid on each of them at this moment.",
  },
  claimed: {
    title: "A bot brings npm's signature",
    text: "The contract verifies npm's real signature on @nx/devkit 21.5.0. A build record from nx's repository could still disprove it.",
    lines: { "guarded-warning": "npm's signature verified", "guarded-devices": "Two devices" },
  },
  stolen: {
    title: "Without Fusebell, the money is gone",
    text: "The thief sends 3,000 to a new address.",
    lines: { "plain-theft": "Stolen" },
    moves: { plain: 2_000 },
  },
  refused: {
    title: "With Fusebell, the transfer is refused",
    text: "Same key, same amount, signed before the proof. The vault now wants the second device for anyone new.",
    lines: { "guarded-theft": "Refused" },
  },
  rent: {
    title: "Rent still goes out",
    text: "The landlord is a saved recipient, so one device can pay 200.",
    lines: { "guarded-rent": "Paid" },
    moves: { vault: 4_800 },
  },
  settled: {
    title: "The bot is paid",
    text: "Nobody produced that build record in time. The claim becomes an incident, and the bounty goes to the bot.",
    lines: { "guarded-warning": "Incident, bot paid" },
  },
};
const ORDER = Object.keys(STEPS) as Step[];

/** What a visitor presses to see these steps, after "Play the thief". The last one comes by itself. */
const PRESS: Partial<Record<Step, string>> = {
  claimed: "Let a bot prove the hijack",
  stolen: "Steal without Fusebell",
  refused: "Steal with Fusebell",
  rent: "Pay the rent",
};
const STEAL = "Play the thief";

const RESULT = "The thief took 3,000 without Fusebell and nothing from the vault.";

const board = get(".board");
const list = get("#steps");
const label = get("#run-label");
const note = get("#run-note");
const stealButton = get<HTMLButtonElement>("#steal");
const stealLabel = get("#steal-label");
const freshButton = get<HTMLButtonElement>("#fresh");
const againButton = get<HTMLButtonElement>("#again");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** The title of a step is read first, then its account changes. */
const REACT_MS = 500;
const COUNT_MS = 500;
/** How long a step stays, so that its text can be read. The lead in style.css takes as long. */
const STEP_MS = 3_400;
const RECORDED = new Map((recorded.events as AttackEvent[]).map((event) => [event.step, event]));
const day = new Date(recorded.events[0]!.at).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** The step that the visitor's next press shows, if the visitor is stepping through the run. */
let next: Step | undefined;

/** A newer playback makes an older one stop. */
let playback = 0;
const balances: Record<Account, number> = { ...START };

function setBalance(account: Account, amount: number, slowly = false): void {
  const field = get(`[data-balance="${account}"]`);
  const from = balances[account];
  balances[account] = amount;
  const start = performance.now();
  const tick = (now: number) => {
    // Another step may have set it again.
    if (balances[account] !== amount) return;
    const done = slowly ? Math.min(1, Math.max(0, now - start) / COUNT_MS) : 1;
    field.textContent = Math.round(from + (amount - from) * done).toLocaleString("en-US");
    if (done < 1) requestAnimationFrame(tick);
  };
  tick(start);
}

function reset(title: string, live = false): void {
  next = undefined;
  stealLabel.textContent = STEAL;
  board.dataset.steps = "";
  delete board.dataset.now;
  for (const [line, text] of Object.entries(LINES)) get(`#${line}`).textContent = text;
  label.textContent = `${title}. Balances in test XLM, rounded`;
  for (const [account, amount] of Object.entries(START)) setBalance(account as Account, amount);
  for (const item of list.children) {
    item.removeAttribute("aria-current");
    item.querySelector("button")!.disabled = live;
    item.querySelector("a")?.remove();
  }
}

/** The steps stay in the page, so that one can close while the next one opens. */
function listSteps(): void {
  list.append(
    ...ORDER.map((step) => {
      const { title, text } = STEPS[step];
      const button = make("button", { type: "button" }, title);
      button.addEventListener("click", () => jump(step));
      const item = make("li", {}, button, make("p", {}, `${text} `));
      item.dataset.step = step;
      return item;
    }),
  );
}

/** Fills the lead beside the steps up to this one. A fraction is on the way to the next. */
function fillTo(index: number): void {
  list.style.setProperty("--fill", String(Math.min(1, index / (ORDER.length - 1))));
}

/** Adds one step to the board. Only the newest one moves. */
function show({ step, hash }: AttackEvent, moving = !calm.matches): void {
  const { title, lines = {}, moves = {} } = STEPS[step];
  for (const item of list.children) item.removeAttribute("aria-current");
  const item = get(`[data-step="${step}"]`);
  item.setAttribute("aria-current", "step");
  const link = transactionLink(hash);
  link.ariaLabel = `Transaction: ${title}`;
  item.querySelector("p")!.append(link);
  // During the recording the lead is already on its way, so that it never stops.
  fillTo(ORDER.indexOf(step) + ("playing" in board.dataset ? 1 : 0));
  const own = playback;
  const move = () => {
    if (own !== playback) return;
    board.dataset.steps += ` ${step}`;
    board.dataset.now = step;
    for (const [line, text] of Object.entries(lines)) get(`#${line}`).textContent = text;
    for (const [account, amount] of Object.entries(moves)) {
      setBalance(account as Account, amount, moving);
    }
  };
  if (moving) setTimeout(move, REACT_MS);
  else move();
}

/** Stops the playback and shows the recording as it was at this step. */
function jump(step: Step): void {
  playback++;
  delete board.dataset.playing;
  reset(`Recorded testnet run, ${day}`);
  // The browser has to see the board without the step, or its movement would not start again.
  void board.offsetWidth;
  const until = ORDER.indexOf(step);
  for (const [i, earlier] of ORDER.slice(0, until + 1).entries()) {
    show(RECORDED.get(earlier)!, i === until && !calm.matches);
  }
}

/** The visitor plays the thief: one press for each step, in the order of the recording. */
async function steal(): Promise<void> {
  const step = next ?? ORDER[0]!;
  if (!next) {
    playback++;
    delete board.dataset.playing;
    reset(`Recorded testnet run, ${day}`);
    note.textContent = "Each press shows what happened next in the recorded run.";
    void board.offsetWidth;
  }
  show(RECORDED.get(step)!);
  next = ORDER[ORDER.indexOf(step) + 1]!;
  const label = PRESS[next];
  if (label) {
    stealLabel.textContent = label;
    return;
  }
  // Nobody has to press for the bounty. The contract pays it when the time is over.
  const own = playback;
  const last = next;
  next = undefined;
  stealLabel.textContent = STEAL;
  await wait(STEP_MS);
  if (own !== playback) return;
  show(RECORDED.get(last)!);
  note.textContent = RESULT;
}

async function play(): Promise<void> {
  const own = ++playback;
  reset(`Recorded testnet run, ${day}`);
  delete board.dataset.playing;
  fillTo(0);
  // The browser has to see the empty lead, or it would run back instead of starting again.
  list.classList.add("empty");
  void list.offsetWidth;
  list.classList.remove("empty");
  board.dataset.playing = "";
  for (const step of ORDER) {
    show(RECORDED.get(step)!);
    if (!calm.matches && step !== ORDER.at(-1)) await wait(STEP_MS);
    if (own !== playback) return;
  }
  delete board.dataset.playing;
  note.textContent = `${RESULT} A fresh run takes about a minute.`;
}

async function runFresh(): Promise<void> {
  const own = ++playback;
  delete board.dataset.playing;
  stealButton.disabled = true;
  freshButton.disabled = true;
  againButton.disabled = true;
  reset("Live on testnet", true);
  note.textContent = "Creating accounts, a vault and a bounty. This takes about half a minute.";
  // Several steps may arrive with one ledger. They are shown one after the other.
  let shown = Promise.resolve<unknown>(undefined);
  try {
    const { runLiveAttack } = await import("./live.js");
    await runLiveAttack((event) => {
      shown = shown.then(() => {
        if (own !== playback) return;
        show(event);
        if (event.step === "claimed") {
          note.textContent =
            "The claim is open. Anyone could disprove it now, so the bot waits 20 seconds for its money.";
        }
        return calm.matches ? undefined : wait(STEP_MS / 2);
      });
    });
    await shown;
    note.textContent = `Done. ${RESULT} Every step links to its transaction.`;
  } catch (error) {
    note.textContent = `The live run stopped. ${explain(error)} The recording works without the network.`;
  } finally {
    stealButton.disabled = false;
    freshButton.disabled = false;
    againButton.disabled = false;
  }
}

export function startReplay(): void {
  listSteps();
  reset(`Recorded testnet run, ${day}`);
  stealButton.addEventListener("click", () => void steal());
  freshButton.addEventListener("click", () => void runFresh());
  againButton.addEventListener("click", () => void play());
  const seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      if (playback === 0) void play();
    },
    { threshold: 0.5 },
  );
  seen.observe(get(".accounts"));
}
