import evidence from "../../../docs/evidence.json";
import { get } from "./dom.js";

/** The bell that a visitor can ring, and the command to copy. */

const COMMAND = "npx fusebell init";
const NOTE = `You rang it for free. A thief's release costs the bot ${evidence.measured.reportFee} XLM to report, and it needs npm's signature.`;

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
  const stage = get("#hero-bell");
  const canvas = get<HTMLCanvasElement>("#hero-bell canvas");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let swing = () => {};
  const ring = () => {
    swing();
    // Starts the waves again, and the flat bell if there is no other.
    stage.classList.remove("rung");
    void stage.offsetWidth;
    stage.classList.add("rung");
    sound();
    get("#ring-note").textContent = NOTE;
  };
  get("#ring").addEventListener("click", ring);
  canvas.addEventListener("click", ring);

  // It is an ornament, so it waits until the page is usable. Its picture stays without WebGL, and for
  // visitors who want less motion.
  const load = () =>
    import("./bell.js")
      .then(({ createBell }) => {
        const bell = createBell(canvas, stage);
        swing = bell.ring;
        stage.classList.add("ready");
      })
      .catch(() => {});
  if (!calm && document.createElement("canvas").getContext("webgl2")) setTimeout(() => void load(), 200);

  const copied = get("#copied");
  get("#copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(COMMAND);
      copied.textContent = "Copied";
    } catch {
      copied.textContent = "Select it to copy";
    }
    setTimeout(() => (copied.textContent = "Copy"), 2_500);
  });
}
