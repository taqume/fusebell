import deployment from "../../../deployment.json";
import { wait } from "./dom.js";
import { Problem, currentLanguage } from "./language.js";

/** Talks to the approval page, which runs on another domain and keeps the passkey. */

const ORIGIN = import.meta.env.DEV ? "http://localhost:5174" : `https://${deployment.approvalHost}`;

const READY_TIMEOUT_MS = 30_000;

export interface NewPasskey {
  /** DER, as the browser exports it. */
  publicKey: Uint8Array;
  credentialId: Uint8Array;
}

export interface Assertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  signature: Uint8Array;
}

export interface ApprovalWindow {
  create(): Promise<NewPasskey>;
  sign(preimage: Uint8Array, credentialId: Uint8Array): Promise<Assertion>;
  close(): void;
}

/** Call it directly in a click handler. A browser blocks windows that open any later. */
export function openApproval(): ApprovalWindow {
  const address = `${ORIGIN}/?lang=${currentLanguage()}`;
  const page = window.open(address, "fusebell-approval", "popup,width=480,height=720");
  if (!page) throw new Problem("The browser blocked the approval window. Allow pop-ups for this site.");

  let isReady: () => void;
  const ready = new Promise<void>((resolve) => (isReady = resolve));
  let answer: (data: { type: string; reason?: string }) => void = () => {};
  const listener = ({ source, origin, data }: MessageEvent) => {
    if (source !== page || origin !== ORIGIN) return;
    if (data.type === "ready") isReady();
    else answer(data);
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
      page.postMessage(message, ORIGIN);
      return await Promise.race([reply, closed]);
    } finally {
      clearInterval(timer);
      window.removeEventListener("message", listener);
    }
  };
  return {
    create: () => ask<NewPasskey>({ type: "create" }, "created"),
    sign: (preimage, credentialId) =>
      ask<Assertion>({ type: "sign", preimage, credentialId }, "signed"),
    close: () => page.close(),
  };
}
