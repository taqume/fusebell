import deployment from "../../../deployment.json";
import { wait } from "./dom.js";
import { Problem } from "./language.js";

/** Talks to the approval page, which runs on another domain and keeps the passkey. */

const ORIGIN = import.meta.env.DEV ? "http://localhost:5174" : `https://${deployment.approvalHost}`;

const READY_TIMEOUT_MS = 30_000;

export interface NewPasskey {
  /** DER, as the browser exports it. */
  publicKey: Uint8Array;
  credentialId: Uint8Array;
  /** What the visitor's password manager calls it. */
  name: string;
}

export interface Assertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  signature: Uint8Array;
}

export interface ApprovalWindow {
  /** `exclude` are passkeys whose devices may not hold this one too. */
  create(exclude?: Uint8Array[]): Promise<NewPasskey>;
  sign(preimage: Uint8Array, credentialId: Uint8Array): Promise<Assertion>;
  close(): void;
}

let opened = 0;

/** Call it directly in a click handler. A browser blocks windows that open any later. */
export function openApproval(): ApprovalWindow {
  // A name of its own, or it would take over the last window while that one still closes.
  const page = window.open(ORIGIN, `fusebell-approval-${++opened}`, "popup,width=480,height=820");
  if (!page) throw new Problem("The browser blocked the approval window. Allow pop-ups for this site.");

  let isReady: () => void;
  const ready = new Promise<void>((resolve) => (isReady = resolve));
  let answer: (data: { type: string; reason?: string }) => void = () => {};
  /** What the window has to answer. It forgets the question when it is reloaded, and asks again. */
  let question: object | null = null;
  const listener = ({ source, origin, data }: MessageEvent) => {
    if (source !== page || origin !== ORIGIN) return;
    if (data.type === "ready") {
      isReady();
      if (question) page.postMessage(question, ORIGIN);
    } else answer(data);
  };
  window.addEventListener("message", listener);

  const ask = async <T>(message: object, expected: string): Promise<T> => {
    let timer = 0;
    const closed = new Promise<never>((_, reject) => {
      timer = window.setInterval(() => {
        if (!page.closed) return;
        clearInterval(timer);
        // The answer and the closing arrive almost together, and the answer has to win.
        setTimeout(() => reject(new Problem("The approval window was closed.")), 300);
      }, 300);
    });
    const reply = new Promise<T>((resolve, reject) => {
      answer = (data) =>
        data.type === expected
          ? resolve(data as T)
          : reject(new Problem("The approval page refused: {reason}.", { reason: String(data.reason) }));
    });
    try {
      const silent = wait(READY_TIMEOUT_MS).then(() => {
        throw new Problem("The approval page does not load. Close its window and try again.");
      });
      await Promise.race([ready, closed, silent]);
      question = message;
      page.postMessage(message, ORIGIN);
      return await Promise.race([reply, closed]);
    } finally {
      clearInterval(timer);
      window.removeEventListener("message", listener);
    }
  };
  return {
    create: (exclude = []) => ask<NewPasskey>({ type: "create", exclude }, "created"),
    sign: (preimage, credentialId) =>
      ask<Assertion>({ type: "sign", preimage, credentialId }, "signed"),
    close: () => page.close(),
  };
}

/** Lets one passkey after the other answer in a window. `name` tells the visitor which one. */
export type Approve = <T>(name: string, use: (page: ApprovalWindow) => Promise<T>) => Promise<T>;

/**
 * A browser opens one window for each click. The first one opens now, if a passkey is needed at all.
 * For each further one, `nextClick` asks the visitor for another click and opens it there.
 */
export function startApprovals(
  needed: boolean,
  nextClick: (name: string) => Promise<ApprovalWindow>,
): { approve: Approve; close: () => void } {
  let page = needed ? openApproval() : null;
  let isFirst = needed;
  let before: Promise<unknown> = Promise.resolve();
  const approve: Approve = (name, use) => {
    // An account asks all its devices at the same time, and a visitor answers one at a time.
    const answer = before.then(async () => {
      if (!isFirst) page = await nextClick(name);
      isFirst = false;
      return use(page!);
    });
    before = answer.catch(() => {});
    return answer;
  };
  return { approve, close: () => page?.close() };
}
