import evidence from "../../../docs/evidence.json";
import { get, make, transactionLink } from "./dom.js";

/** The report on our own package, at the speed at which it happened. */

const { publishedAt, sealedAt, reportedAt, transaction } = evidence.ownPackage;
const start = Date.parse(publishedAt);
const TOTAL_MS = Date.parse(reportedAt) - start;
const MARKS: [string, string][] = [
  [publishedAt, "npm lists the release"],
  [sealedAt, "The watcher seals npm's signature"],
  [reportedAt, "The incident is on Stellar"],
];

const clock = get("#clock");
const track = get("#track");
const marks = MARKS.map(([at, text]) => {
  const mark = make("li", {}, make("b", {}, `${at.slice(11, 19)} UTC`), text);
  return { mark, after: Date.parse(at) - start };
});

let run = 0;

function show(ms: number): void {
  clock.textContent = (ms / 1_000).toFixed(1).padStart(4, "0");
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
  };
  requestAnimationFrame(tick);
}

export function startMoment(): void {
  get("#marks").append(...marks.map(({ mark }) => mark));
  marks.forEach(({ mark, after }) => mark.style.setProperty("--at", String(after / TOTAL_MS)));
  show(TOTAL_MS);
  get<HTMLAnchorElement>("#moment-link").href = transactionLink(transaction).href;
  get("#replay-moment").addEventListener("click", play);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // It has not begun before somebody looks at it.
  show(0);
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
