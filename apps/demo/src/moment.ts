import evidence from "../../../docs/evidence.json";
import { get, make, transactionLink } from "./dom.js";
import { locale, onLanguage, say, type Message } from "./language.js";
import { ringRope } from "./rope.js";

/** The report on our own package, at the speed at which it happened. */

const { publishedAt, sealedAt, reportedAt, transaction } = evidence.ownPackage;
const start = Date.parse(publishedAt);
const TOTAL_MS = Date.parse(reportedAt) - start;
const MARKS: [string, Message][] = [
  [publishedAt, "npm lists the release"],
  [sealedAt, "The watcher seals npm's signature"],
  [reportedAt, "The incident is on Stellar"],
];

const section = get("#moment");
const clock = get("#clock");
const track = get("#track");
const marks = MARKS.map(([at, text]) => ({
  at,
  text,
  mark: make("li"),
  after: Date.parse(at) - start,
}));

let run = 0;
let shown = TOTAL_MS;

function show(ms: number): void {
  shown = ms;
  clock.textContent = (ms / 1_000).toLocaleString(locale(), {
    minimumIntegerDigits: 2,
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  // The light goes on when the incident is on Stellar.
  section.toggleAttribute("data-proven", ms >= TOTAL_MS);
  track.style.setProperty("--done", String(ms / TOTAL_MS));
  for (const { mark, after } of marks) mark.classList.toggle("reached", ms >= after);
}

function play(): void {
  const own = ++run;
  const began = performance.now();
  const tick = (now: number) => {
    if (own !== run) return;
    const ms = Math.min(TOTAL_MS, Math.max(0, now - began));
    show(ms);
    if (ms < TOTAL_MS) requestAnimationFrame(tick);
    else ringRope();
  };
  requestAnimationFrame(tick);
}

export function startMoment(): void {
  for (const { at, text, mark, after } of marks) {
    mark.append(make("b", {}, `${at.slice(11, 19)} UTC`), say(text));
    mark.style.setProperty("--at", String(after / TOTAL_MS));
    get("#marks").append(mark);
  }
  show(TOTAL_MS);
  onLanguage(() => show(shown));
  get<HTMLAnchorElement>("#moment-link").href = transactionLink(transaction).href;
  get("#replay-moment").addEventListener("click", play);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // It goes back to its start shortly before somebody sees it. Until then it shows how it ended.
  const near = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      near.disconnect();
      show(0);
    },
    { rootMargin: "50% 0px" },
  );
  near.observe(section);
  const seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      play();
    },
    { threshold: 0.8 },
  );
  seen.observe(track);
}
