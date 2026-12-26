import { get } from "./dom.js";

/** The bell's rope along the edge of the page. The bell comes down as far as a visitor has scrolled. */

const rope = get("#rope");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const GRAVITY = 60;
const DAMPING = 2.4;
/** About 40 degrees. */
const MAX_ANGLE = 0.7;
/** Speed for each pixel of scrolling, and for a ring. */
const PUSH = 0.012;
const RING = 7;

let angle = 0;
let speed = 0;
let last = 0;
let frame = 0;

function swing(now: number): void {
  const step = Math.min(0.033, (now - last) / 1_000);
  last = now;
  speed += (-GRAVITY * Math.sin(angle) - DAMPING * speed) * step;
  angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle + speed * step));
  rope.style.setProperty("--angle", `${angle}rad`);
  // It rests until something moves it again.
  frame = Math.abs(speed) + Math.abs(angle) > 0.01 ? requestAnimationFrame(swing) : 0;
}

function push(by: number): void {
  if (calm.matches) return;
  speed += by;
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(swing);
}

/** Something was proven. */
export const ringRope = () => push(speed < 0 ? -RING : RING);

/** `onScroll` hears how far the visitor scrolled, for the large bell. */
export function startRope(onScroll: (pixels: number) => void): void {
  const hero = get(".hero");
  let before = scrollY;
  const follow = () => {
    const moved = scrollY - before;
    before = scrollY;
    const way = document.documentElement.scrollHeight - innerHeight;
    rope.style.setProperty("--down", String(way > 0 ? Math.min(1, scrollY / way) : 0));
    rope.classList.toggle("out", scrollY > hero.offsetHeight / 2);
    push(Math.max(-3, Math.min(3, moved * PUSH)));
    onScroll(moved);
  };
  addEventListener("scroll", follow, { passive: true });
  addEventListener("resize", follow);
  follow();
}
