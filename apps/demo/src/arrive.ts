/** Lets the parts of the page rise a little when a visitor scrolls to them. They are never hidden. */

const PARTS =
  ".moment > *, #proof .split > *, #work-title, .tabs, #status-title, #status-body > *";

export function startArrivals(): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const seen = new IntersectionObserver(
    (entries) => {
      const arriving = entries.filter(({ isIntersecting }) => isIntersecting);
      for (const [order, { target }] of arriving.entries()) {
        seen.unobserve(target);
        (target as HTMLElement).style.setProperty("--order", String(order));
        target.classList.replace("waiting", "arriving");
      }
    },
    { rootMargin: "0px 0px -12%" },
  );
  for (const part of document.querySelectorAll(PARTS)) {
    // What a visitor sees already does not move.
    if (part.getBoundingClientRect().top < innerHeight) continue;
    part.classList.add("waiting");
    seen.observe(part);
  }
}
