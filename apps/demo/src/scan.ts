import type { Reason } from "@fusebell/core";
import ownLockfile from "../../../package-lock.json?url";
import { explain, get, make } from "./dom.js";
import { Problem, follow, locale, say, write } from "./language.js";
import type { PastMatch } from "./past.js";
import type { Project, ScanResult } from "./scan-live.js";

/** Reads a visitor's lock file in this browser and shows what `fusebell gate` would say about it. */

const MAX_BYTES = 10_000_000;
/** One round. npm's answers are long, so a large project goes on only if its visitor wants to. */
const PACKAGES_AT_ONCE = 250;

const area = get("#scan");
const field = get<HTMLTextAreaElement>("#lock");
const chooser = get<HTMLInputElement>("#lock-file");
const state = get("#scan-state");
const meter = get("#scan-answer .meter i");
const more = get<HTMLButtonElement>("#scan-more");
const stop = get<HTMLButtonElement>("#scan-stop");

/** Only the latest scan is shown. */
let latest = 0;
let running = new AbortController();

function describe(reason: Reason): Text {
  const { id } = reason;
  switch (reason.kind) {
    case "outside":
      return say("{id} does not come from npm's registry", { id });
    case "missing":
      return say("{id} is not on npm", { id });
    case "different":
      return say("{id}: npm lists another file", { id });
    case "young":
      return say("{id} is {hours} hours old", { id, hours: reason.hours });
    case "contested":
      return say("{id}: {accounts} Stellar accounts claim it", { id, accounts: reason.accounts });
    case "unreadable":
      return say("{id}: its team's record on Stellar cannot be read", { id });
    case "other-account":
      return say("{id}: npm links it to another account", { id });
    case "open":
      return say("{id} has an open incident on Stellar", { id });
    case "reported":
      return say("{id} was reported on Stellar", { id });
    case "unapproved":
      return say("{id}: its team did not approve this file on Stellar in time", { id });
  }
}

function describePast({ name, version, published, locked }: PastMatch): Text {
  const id = `${name}@${version}`;
  if (locked.includes(version)) return say("{id} is in your lock file", { id });
  const day = () => new Date(published).toLocaleDateString(locale(), { dateStyle: "medium", timeZone: "UTC" });
  return say("{id}, {day}. You have {locked}", { id, day, locked: locked.join(", ") });
}

function fill(id: string, items: (Text | string)[] | null): void {
  const group = get<HTMLDetailsElement>(id);
  group.classList.toggle("some", Boolean(items?.length));
  group.querySelector("b")!.replaceChildren(items ? String(items.length) : "–");
  group.querySelector("ul")!.replaceChildren(...(items ?? []).map((item) => make("li", {}, item)));
  if (!items?.length) group.open = false;
}

function show(result: ScanResult | null): void {
  fill("#scan-wait", result && result.wait.map(describe));
  fill("#scan-approved", result && result.approved.map(({ id }) => id));
  fill("#scan-watchable", result && result.watchable);
  // Whoever asks wants to know this first.
  if (result?.wait.length) get<HTMLDetailsElement>("#scan-wait").open = true;
}

async function round(project: Project, own: number): Promise<void> {
  const { signal } = (running = new AbortController());
  const before = project.answered;
  const count = Math.min(project.waiting, PACKAGES_AT_ONCE);
  const total = before + count;
  const progress = () => {
    if (own !== latest) return;
    meter.style.width = `${(project.answered / total) * 100}%`;
    write(state, "Asking npm: {done} of {total} packages", { done: project.answered, total });
  };
  state.className = "";
  more.hidden = true;
  stop.hidden = false;
  progress();
  await project.ask(count, signal, progress);
  stop.hidden = own === latest;
  const result = await project.judge();
  if (own !== latest) return;
  show(result);
  const { answered, waiting } = project;
  const missed = !signal.aborted && answered < total;
  state.className = missed || !result.asked ? "problem" : "";
  if (missed) {
    write(state, "npm did not answer for every package. {answered} are checked.", { answered });
  } else if (!result.asked) {
    write(state, "{answered} packages checked, but Stellar does not answer. Approvals and incidents are missing.", { answered });
  } else if (project.uncompared) {
    write(state, "{answered} packages checked. This yarn.lock has no npm digests, so names and versions were compared.", { answered });
  } else {
    write(state, answered === 1 ? "1 package checked" : "{answered} packages checked", { answered });
  }
  more.hidden = waiting === 0;
  write(more, "Check the other {waiting}", { waiting });
  more.onclick = () => void round(project, own);
}

async function scan(read: () => Promise<string>): Promise<void> {
  const own = ++latest;
  // A phone shows the result only from now on.
  area.classList.add("asked");
  running.abort();
  show(null);
  fill("#scan-past", null);
  meter.style.width = "0";
  more.hidden = true;
  stop.hidden = true;
  state.className = "";
  write(state, "Reading the lock file");
  try {
    const [text, { Project }] = await Promise.all([read(), import("./scan-live.js")]);
    if (text.length > MAX_BYTES) throw new Problem("This file is larger than 10 MB.");
    if (own !== latest) return;
    const project = new Project(text);
    fill("#scan-past", project.past.map(describePast));
    await round(project, own);
  } catch (error) {
    if (own !== latest) return;
    state.className = "problem";
    state.replaceChildren(follow(() => explain(error)));
  }
}

async function scanFile(file: File): Promise<void> {
  await scan(async () => {
    if (file.size > MAX_BYTES) throw new Problem("This file is larger than 10 MB.");
    return file.text();
  });
}

export function startScan(): void {
  get("#lock-choose").addEventListener("click", () => chooser.click());
  chooser.addEventListener("change", () => {
    const file = chooser.files?.[0];
    if (file) void scanFile(file);
    // The same file can be chosen again after a change.
    chooser.value = "";
  });
  field.addEventListener("paste", (event) => {
    const text = event.clipboardData?.getData("text");
    if (!text) return;
    // A long text would make the field slow, and nobody edits it here.
    event.preventDefault();
    void scan(async () => text);
  });
  area.addEventListener("dragover", (event) => {
    event.preventDefault();
    area.classList.add("over");
  });
  area.addEventListener("dragleave", () => area.classList.remove("over"));
  area.addEventListener("drop", (event) => {
    event.preventDefault();
    area.classList.remove("over");
    const file = event.dataTransfer?.files[0];
    if (file) void scanFile(file);
  });
  get("#lock-example").addEventListener("click", () => void scan(async () => (await fetch(ownLockfile)).text()));
  stop.addEventListener("click", () => running.abort());
}
