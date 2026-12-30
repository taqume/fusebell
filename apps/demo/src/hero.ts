import evidence from "../../../docs/evidence.json";
import { get, phone } from "./dom.js";
import { locale, write } from "./language.js";
import { startRope } from "./rope.js";

/** The bell that a visitor can ring, and the commands to copy. */

/** How long a visitor has to do nothing before the bell is built. */
const QUIET_MS = 1_000;

const reportFee = () =>
  Number(evidence.measured.reportFee).toLocaleString(locale(), { maximumFractionDigits: 7 });

let audio: AudioContext | undefined;

/** A struck bell: a few tones that do not fit a scale, the higher ones fade first. */
function sound(): void {
  audio ??= new AudioContext();
  const now = audio.currentTime;
  for (const [ratio, volume, seconds] of [
    [0.5, 0.05, 3.2],
    [1, 0.08, 2.6],
    [1.19, 0.05, 1.9],
    [1.5, 0.03, 1.4],
    [2, 0.05, 1.1],
    [2.74, 0.025, 0.6],
  ] as const) {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 523 * ratio;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    tone.connect(gain).connect(audio.destination);
    tone.start(now);
    tone.stop(now + seconds);
  }
}

export function startHero(): void {
  const { publishedAt, account } = evidence.ownPackage;
  const seconds = Math.round((Date.parse(account.refusedAt) - Date.parse(publishedAt)) / 1_000);
  write(get("#live-run"), "A real npm release: from its listing to a refused thief in {seconds} seconds", { seconds });
  const stage = get("#hero-bell");
  const canvas = get<HTMLCanvasElement>("#hero-bell canvas");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let swing = () => {};
  let sway = (_pixels: number) => {};
  const ring = () => {
    swing();
    // Starts the waves again, and the flat bell if there is no other.
    stage.classList.remove("rung");
    void stage.offsetWidth;
    stage.classList.add("rung");
    sound();
    write(
      get("#ring-note"),
      "You rang it for free. A thief's release costs the bot {fee} XLM to report, and it needs npm's signature.",
      { fee: reportFee },
    );
  };
  get("#ring").addEventListener("click", ring);
  canvas.addEventListener("click", ring);

  startRope((pixels) => sway(pixels));

  // It is an ornament, so it waits until the page is usable. Its picture stays without WebGL, and for
  // visitors who want less motion.
  const load = () =>
    import("./bell.js")
      .then(({ createBell }) => {
        const bell = createBell(canvas, stage);
        swing = bell.ring;
        sway = bell.sway;
        stage.classList.add("ready");
      })
      .catch(() => {});
  // Without a graphics card, building it blocks the page for a second or more. So it waits until it is
  // in sight and the visitor has done nothing for a moment.
  let visible = false;
  let quiet = 0;
  const done = new AbortController();
  const wait = () => {
    clearTimeout(quiet);
    if (!visible) return;
    quiet = window.setTimeout(() => {
      done.abort();
      seen.disconnect();
      void load();
    }, QUIET_MS);
  };
  const seen = new IntersectionObserver(
    ([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      wait();
    },
    { threshold: 0.5 },
  );
  // A phone shows the picture, which a visitor cannot ring.
  if (!calm && !phone.matches && document.createElement("canvas").getContext("webgl2")) {
    seen.observe(stage);
    for (const action of ["pointerdown", "keydown", "scroll"]) {
      addEventListener(action, wait, { passive: true, signal: done.signal });
    }
  }

  for (const button of document.querySelectorAll<HTMLElement>("[data-copy]")) {
    const copied = button.querySelector("span")!;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy!);
        write(copied, "Copied");
      } catch {
        write(copied, "Select it to copy");
      }
      setTimeout(() => write(copied, "Copy"), 2_500);
    });
  }
}
