import { explain, make } from "./dom.js";
import { Problem, follow, say, write, type Message } from "./language.js";

/** The buttons of the visitor's vault. Only one of them works at a time. */

export type Show = (...outcome: (Node | string)[]) => void;

export interface Action {
  label: Message;
  /** Runs inside the click, so it may open a window. `show` replaces what stands below the buttons. */
  run: (show: Show) => Promise<(Node | string)[]>;
  done?: () => void;
}

let busy = false;

/** Buttons stay reachable while one works. A disabled one would take the keyboard's place away. */
function setBusy(value: boolean): void {
  busy = value;
  for (const button of document.querySelectorAll<HTMLElement>("#vault [data-action]")) {
    button.ariaDisabled = value ? "true" : null;
  }
}

/** Builds a button that shows what became of its action in `result`. */
export function actionButton({ label, run, done }: Action, result: HTMLElement): HTMLButtonElement {
  const button = make("button", { type: "button" }, say(label));
  button.dataset.action = "";
  button.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    result.classList.remove("problem");
    write(result, "Working. This can take half a minute.");
    try {
      const outcome = await run((...nodes) => result.replaceChildren(...nodes));
      result.replaceChildren(...outcome);
      setBusy(false);
      // A cancelled payment takes its button along, and the keyboard would lose its place.
      if (!button.isConnected) result.focus({ preventScroll: true });
      done?.();
    } catch (error) {
      setBusy(false);
      result.classList.add("problem");
      result.replaceChildren(follow(() => explain(error)));
      if (error instanceof Problem && error.link) {
        result.append(" ", make("a", { href: error.link, target: "_blank", rel: "noreferrer" }, new URL(error.link).host));
      }
    }
  });
  return button;
}
