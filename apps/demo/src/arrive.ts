/** Lets the parts of the page appear when a visitor scrolls to them. */

const PARTS =
  ".story, .account, .controls, #roles-title, .roles > *, .moment > *, .split > *, #status-title, #status-body > *";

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
    // What a visitor sees already does not disappear again.
    if (part.getBoundingClientRect().top < innerHeight) continue;
    part.classList.add("waiting");
    seen.observe(part);
  }
}
