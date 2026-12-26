import { explain, make } from "./dom.js";

/** The buttons of the visitor's vault. Only one of them works at a time. */

export interface Action {
  label: string;
  /** Runs inside the click, so it may open a window. */
  run: () => Promise<(Node | string)[]>;
  done?: () => void;
}

/** Builds a button that shows what became of its action in `result`. */
export function actionButton({ label, run, done }: Action, result: HTMLElement): HTMLButtonElement {
  const button = make("button", { type: "button" }, label);
  button.addEventListener("click", async () => {
    const usable = document.querySelectorAll<HTMLButtonElement>("#vault-steps button:enabled");
    for (const other of usable) other.disabled = true;
    result.className = "result";
    result.textContent = "Working. This can take half a minute.";
    try {
      const outcome = await run();
      result.replaceChildren(...outcome);
      // A cancelled payment takes its button along, and the keyboard would lose its place.
      if (!button.isConnected) result.focus({ preventScroll: true });
      for (const other of usable) other.disabled = false;
      done?.();
    } catch (error) {
      for (const other of usable) other.disabled = false;
      result.className = "result problem";
      result.textContent = explain(error);
    }
  });
  return button;
}
