import { get } from "./dom.js";

/** Three ways in, one at a time. Links to a panel open it first, because nobody can scroll to a closed one. */

const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const panelOf = (tab: HTMLElement) => get(`#${tab.getAttribute("aria-controls")}`);
const listeners: ((panel: string) => void)[] = [];

/** Runs when another panel opens. */
export const onPanel = (run: (panel: string) => void) => void listeners.push(run);

export const openPanel = () => panelOf(tabs.find((tab) => tab.ariaSelected === "true")!).id;

function select(chosen: HTMLElement): void {
  for (const tab of tabs) {
    const open = tab === chosen;
    tab.ariaSelected = String(open);
    tab.tabIndex = open ? 0 : -1;
    panelOf(tab).hidden = !open;
  }
  for (const run of listeners) run(panelOf(chosen).id);
}

const tabFor = (hash: string) => tabs.find((tab) => `#${tab.getAttribute("aria-controls")}` === hash);

export function startTabs(): void {
  for (const [i, tab] of tabs.entries()) {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", ({ key }) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
      if (!step) return;
      const next = tabs.at((i + step) % tabs.length)!;
      select(next);
      next.focus();
    });
  }
  select(tabFor(location.hash) ?? tabs[0]!);
  if (tabFor(location.hash)) get(location.hash).scrollIntoView();
  addEventListener("click", ({ target }) => {
    const link = (target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    const tab = link && tabFor(link.hash);
    if (tab) select(tab);
  });
}
