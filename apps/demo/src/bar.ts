import { get } from "./dom.js";
import { LANGUAGES, chooseLanguage, currentLanguage, isLanguage, onLanguage } from "./language.js";
import { onPanel, openPanel } from "./tabs.js";

/** The bar at the top: where the visitor is, the way to the other parts, and the language. */

/** Opens and closes a panel. Escape, a press elsewhere and a choice in it close it. */
function openWith(button: HTMLElement, panel: HTMLElement): void {
  const set = (open: boolean) => {
    button.ariaExpanded = String(open);
    panel.toggleAttribute("data-open", open);
  };
  button.addEventListener("click", () => set(button.ariaExpanded !== "true"));
  panel.addEventListener("click", ({ target }) => {
    if ((target as Element).closest("a, [data-language]")) set(false);
  });
  addEventListener("pointerdown", ({ target }) => {
    if (!panel.contains(target as Node) && !button.contains(target as Node)) set(false);
  });
  addEventListener("keydown", ({ key }) => {
    if (key !== "Escape" || button.ariaExpanded !== "true") return;
    set(false);
    button.focus();
  });
}

function startLanguages(): void {
  const now = get("#language-now");
  const choices = document.querySelectorAll<HTMLButtonElement>("[data-language]");
  const mark = () => {
    now.textContent = currentLanguage().toUpperCase();
    for (const choice of choices) {
      choice.ariaPressed = String(choice.dataset.language === currentLanguage());
    }
  };
  for (const choice of choices) {
    choice.addEventListener("click", () => {
      const next = choice.dataset.language;
      if (isLanguage(next)) chooseLanguage(next);
    });
  }
  if (choices.length !== LANGUAGES.length) throw new Error("index.html lacks a language");
  onLanguage(mark);
  mark();
}

export function startBar(): void {
  const bar = get(".top");
  const float = () => bar.classList.toggle("afloat", scrollY > 24);
  addEventListener("scroll", float, { passive: true });
  float();

  // The part that crosses the middle of the screen is where the visitor is.
  const links = bar.querySelectorAll<HTMLAnchorElement>("nav a");
  let place = "";
  const mark = () => {
    const id = place === "work" ? openPanel() : place;
    for (const link of links) {
      if (link.hash === `#${id}`) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  };
  onPanel(mark);
  const here = new IntersectionObserver(
    (entries) => {
      const part = entries.find(({ isIntersecting }) => isIntersecting)?.target;
      if (!part) return;
      place = part.id;
      mark();
    },
    { rootMargin: "-45% 0px -54%" },
  );
  for (const part of document.querySelectorAll("main > section")) here.observe(part);

  openWith(get("#menu-button"), get("#menu"));
  openWith(get("#language"), get("#languages"));
  startLanguages();
}
