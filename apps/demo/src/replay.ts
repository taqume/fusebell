import recorded from "../data/recorded-run.json";
import type { AttackEvent, AttackResult, Step } from "./attack.js";
import { explain, get, make, transactionLink, wait } from "./dom.js";
import { clearCoins, fly } from "./flight.js";
import { amount, locale, onLanguage, say, t, write, type Message } from "./language.js";
import { ringRope } from "./rope.js";
import { openTheft, startTheft } from "./steal.js";

/** The theft on two accounts, one scene for each step. A recorded and a live run look alike. */

/** What everybody holds before the theft. */
const START = { plain: 5_000, vault: 5_000, thief: 0, landlord: 0, bot: 0 };
type Holder = keyof typeof START;

/** The lines of the two accounts before anything has happened. */
const LINES = {
  "plain-devices": "One device",
  "plain-theft": "Not sent yet",
  "guarded-devices": "One device",
  "guarded-theft": "Not sent yet",
} satisfies Record<string, Message>;
type Line = keyof typeof LINES;

interface Scene {
  /** Its name in the list of steps. */
  title: Message;
  headline: Message;
  text: Message;
  /** What the accounts say from this step on. */
  lines?: Partial<Record<Line, Message>>;
  moves?: Partial<Record<Holder, number>>;
  /** What crosses the stage. A gate sends it back. */
  coin?: { text: Message | number; from: string; to: string; gate?: string };
}

const STEPS: Record<Step, Scene> = {
  ready: {
    title: "The thief has the user's key",
    headline: "The thief has the key",
    text: "Both accounts allow 3,000. We set the daily limit to 4,000, so only the proof can stop it.",
  },
  claimed: {
    title: "A bot brings npm's signature",
    headline: "A bot proves the hijack",
    text: "The contract verified npm's signature on @nx/devkit 21.5.0. nx's repository has no record of building it.",
    lines: { "guarded-devices": "Two devices" },
    coin: { text: "npm's signature", from: "#bot dd", to: "#guarded .bell" },
  },
  stolen: {
    title: "Without Fusebell, the money is gone",
    headline: "3,000 stolen",
    text: "The thief sends 3,000 to a new address.",
    lines: { "plain-theft": "Stolen" },
    moves: { plain: 2_000, thief: 3_000 },
    coin: { text: 3_000, from: "#plain b", to: "#thief dd" },
  },
  refused: {
    title: "With Fusebell, the transfer is refused",
    headline: "Refused",
    text: "Same key, same amount, signed before the proof. Anyone new now needs the second device.",
    lines: { "guarded-theft": "Refused" },
    coin: { text: 3_000, from: "#guarded b", to: "#thief dd", gate: ".gate" },
  },
  rent: {
    title: "Rent still goes out",
    headline: "The rent still goes out",
    text: "The landlord is a saved recipient, so one device is enough.",
    moves: { vault: 4_800, landlord: 200 },
    coin: { text: 200, from: "#guarded b", to: "#landlord dd" },
  },
  settled: {
    title: "The bot is paid",
    headline: "The bot gets paid",
    text: "Nobody disproved the claim in time, so the bounty goes to the bot.",
    // The bot also gets its own deposit of 50 back, which is not a bounty.
    moves: { bot: 50 },
    coin: { text: 50, from: "#guarded .bell", to: "#bot dd" },
  },
};
const ORDER = Object.keys(STEPS) as Step[];

/** What a visitor presses to see these steps, after "Play the thief". The last one comes by itself. */
const PRESS: Partial<Record<Step, Message>> = {
  claimed: "Let a bot prove the hijack",
  stolen: "Steal without Fusebell",
  refused: "Steal with Fusebell",
  rent: "Pay the rent",
};
const STEAL = "Play the thief";

const scene = get("#replay");
const board = get(".board");
const stage = get(".accounts");
const list = get("#steps");
const label = get("#run-label");
const note = get("#run-note");
const stealButton = get<HTMLButtonElement>("#steal");
const stealLabel = get("#steal-label");
const freshButton = get<HTMLButtonElement>("#fresh");
const againButton = get<HTMLButtonElement>("#again");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const COUNT_MS = 500;
/**
 * How long a step stays, so that its text can be read. The lead in style.css takes a little longer,
 * so that it does not stop when a slow page is late.
 */
const STEP_MS = 3_400;
const RECORDED = new Map((recorded.events as AttackEvent[]).map((event) => [event.step, event]));
const day = () =>
  new Date(recorded.events[0]!.at).toLocaleDateString(locale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** The step that the visitor's next press shows, if the visitor is stepping through the run. */
let next: Step | undefined;

/** The fresh run on the stage. Its visitor may go on with its stolen key. */
let fresh: AttackResult | undefined;

/** A newer playback makes an older one stop. */
let playback = 0;
const balances: Record<Holder, number> = { ...START };
const holders = Object.keys(START) as Holder[];

function setBalance(holder: Holder, value: number, slowly = false): void {
  const field = get(`[data-balance="${holder}"]`);
  const from = balances[holder];
  balances[holder] = value;
  const start = performance.now();
  const tick = (now: number) => {
    // Another step may have set it again.
    if (balances[holder] !== value) return;
    const done = slowly ? Math.min(1, Math.max(0, now - start) / COUNT_MS) : 1;
    field.textContent = amount(from + (value - from) * done);
    if (done < 1) requestAnimationFrame(tick);
  };
  tick(start);
}

function reset(live = false): void {
  next = undefined;
  fresh = undefined;
  clearCoins(stage);
  write(stealLabel, STEAL);
  board.dataset.steps = "";
  delete board.dataset.now;
  delete scene.dataset.scene;
  for (const [line, text] of Object.entries(LINES)) write(get(`#${line}`), text);
  label.replaceChildren(
    live ? say("Live on testnet") : say("Recorded testnet run, {day}", { day }),
    ". ",
    say("Balances in test XLM, rounded"),
  );
  for (const holder of holders) setBalance(holder, START[holder]);
  for (const item of list.children) {
    item.removeAttribute("aria-current");
    item.querySelector("button")!.disabled = live;
    item.querySelector("a")?.remove();
  }
}

/** All scenes stay in the page, one over the other, so that nothing moves when they change. */
function listSteps(): void {
  list.append(
    ...ORDER.map((step) => {
      const { title, headline, text } = STEPS[step];
      const button = make("button", { type: "button" }, make("span", { className: "unseen" }, say(title)));
      button.addEventListener("click", () => jump(step));
      const item = make(
        "li",
        {},
        button,
        make("div", { className: "tell" }, make("strong", {}, say(headline)), make("p", {}, say(text))),
      );
      item.dataset.step = step;
      return item;
    }),
  );
}

/** Fills the lead between the steps up to this one. */
function fillTo(index: number): void {
  list.style.setProperty("--fill", String(Math.min(1, index / (ORDER.length - 1))));
}

/** What the language changes besides the texts: the size of the headlines and the names of the links. */
function fitLanguage(): void {
  const lengths = ORDER.map((step) => t(STEPS[step].headline).length);
  list.style.setProperty("--longest", String(Math.max(...lengths)));
  for (const [i, step] of ORDER.entries()) {
    const item = get(`[data-step="${step}"]`);
    item.style.setProperty("--letters", String(lengths[i]));
    item.querySelector("button")!.title = t(STEPS[step].title);
    const link = item.querySelector("a");
    if (link) link.ariaLabel = t("Transaction: {step}", { step: t(STEPS[step].title) });
  }
}

/** Adds one step to the scene. Money moves first, and everything else changes when it lands. */
function show({ step, hash }: AttackEvent, moving = !calm.matches): void {
  const { lines = {}, moves = {}, coin } = STEPS[step];
  const item = get(`[data-step="${step}"]`);
  item.querySelector(".tell")!.append(transactionLink(hash));
  fitLanguage();
  // During the recording the lead is already on its way, so that it never stops.
  fillTo(ORDER.indexOf(step) + ("playing" in board.dataset ? 1 : 0));
  const own = playback;
  const change = (leaving: boolean) => {
    for (const [holder, value] of Object.entries(moves) as [Holder, number][]) {
      if (value < START[holder] === leaving) setBalance(holder, value, moving);
    }
  };
  const land = () => {
    if (own !== playback) return;
    for (const other of list.children) other.removeAttribute("aria-current");
    item.setAttribute("aria-current", "step");
    board.dataset.steps += ` ${step}`;
    board.dataset.now = step;
    scene.dataset.scene = step;
    if (step === "claimed") ringRope();
    for (const [line, text] of Object.entries(lines)) write(get(`#${line}`), text);
    change(false);
  };
  change(true);
  if (!moving || !coin) {
    land();
    return;
  }
  const text = typeof coin.text === "number" ? document.createTextNode(amount(coin.text)) : say(coin.text);
  const gate = coin.gate ? get(coin.gate) : undefined;
  void fly(stage, { text, from: get(coin.from), to: get(coin.to), gate }, land);
}

/** Stops the playback and shows the recording as it was at this step. */
function jump(step: Step): void {
  playback++;
  delete board.dataset.playing;
  reset();
  // The browser has to see the board without the step, or its movement would not start again.
  void board.offsetWidth;
  const until = ORDER.indexOf(step);
  for (const [i, earlier] of ORDER.slice(0, until + 1).entries()) {
    show(RECORDED.get(earlier)!, i === until && !calm.matches);
  }
}

/** The visitor plays the thief: one press for each step, in the order of the recording. */
async function steal(): Promise<void> {
  if (fresh) {
    openTheft(fresh);
    return;
  }
  const step = next ?? ORDER[0]!;
  if (!next) {
    playback++;
    delete board.dataset.playing;
    reset();
    void board.offsetWidth;
  }
  show(RECORDED.get(step)!);
  next = ORDER[ORDER.indexOf(step) + 1]!;
  const press = PRESS[next];
  if (press) {
    write(stealLabel, press);
    return;
  }
  // Nobody has to press for the bounty. The contract pays it when the time is over.
  const own = playback;
  const last = next;
  next = undefined;
  write(stealLabel, STEAL);
  await wait(STEP_MS);
  if (own !== playback) return;
  show(RECORDED.get(last)!);
  write(note, "The thief took 3,000 without Fusebell and nothing from the vault.");
}

async function play(): Promise<void> {
  const own = ++playback;
  reset();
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
  write(
    note,
    "The thief took 3,000 without Fusebell and nothing from the vault. A fresh run takes about a minute.",
  );
}

async function runFresh(): Promise<void> {
  const own = ++playback;
  delete board.dataset.playing;
  stealButton.disabled = true;
  freshButton.disabled = true;
  againButton.disabled = true;
  reset(true);
  write(note, "Creating accounts, a vault and a bounty. This takes about half a minute.");
  // Several steps may arrive with one ledger. They are shown one after the other.
  let shown = Promise.resolve<unknown>(undefined);
  try {
    const { runLiveAttack } = await import("./live.js");
    const run = await runLiveAttack((event) => {
      shown = shown.then(() => {
        if (own !== playback) return;
        show(event);
        if (event.step === "claimed") {
          write(
            note,
            "The claim is open. Anyone could disprove it now, so the bot waits 20 seconds for its money.",
          );
        }
        return calm.matches ? undefined : wait(STEP_MS / 2);
      });
    });
    await shown;
    fresh = run;
    write(stealLabel, "Now steal it yourself");
    write(
      note,
      "Done. The thief took 3,000 without Fusebell and nothing from the vault. Every step links to its transaction.",
    );
  } catch (error) {
    write(note, "The live run stopped. {reason} The recording works without the network.", {
      reason: () => explain(error),
    });
  } finally {
    stealButton.disabled = false;
    freshButton.disabled = false;
    againButton.disabled = false;
  }
}

export function startReplay(): void {
  listSteps();
  startTheft();
  reset();
  // The scene has its first words before anybody comes near.
  show(RECORDED.get(ORDER[0]!)!, false);
  onLanguage(() => {
    fitLanguage();
    for (const holder of holders) setBalance(holder, balances[holder]);
  });
  stealButton.addEventListener("click", () => void steal());
  // The link of the first screen goes to the scene and is the first press at once.
  get("#play").addEventListener("click", () => {
    if (stealButton.disabled) return;
    next = undefined;
    fresh = undefined;
    void steal();
  });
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
  seen.observe(stage);
}
