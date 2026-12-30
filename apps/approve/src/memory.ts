import { hex, type Order } from "./order.js";

/** What this page remembers in the visitor's own browser. Without storage it works, but forgets. */

const KEPT = 20;
/** Two equal payments within this time are more likely a mistake or a trick than a wish. */
const REPEAT_MS = 3_600_000;

function read<T>(name: string): T[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(name) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function add(name: string, entry: object): void {
  try {
    localStorage.setItem(name, JSON.stringify([...read(name), entry].slice(-KEPT)));
  } catch {
    // Storage is full or switched off.
  }
}

export function storedLanguage(): string | null {
  try {
    return localStorage.getItem("language");
  } catch {
    return null;
  }
}

export function storeLanguage(language: string): void {
  try {
    localStorage.setItem("language", language);
  } catch {
    // The choice then lasts until the window closes.
  }
}

interface NamedPasskey {
  id: string;
  name: string;
}

export const rememberPasskey = (credentialId: Uint8Array, name: string) =>
  add("passkeys", { id: hex(credentialId), name });

export const passkeyName = (credentialId: Uint8Array): string | undefined =>
  read<NamedPasskey>("passkeys").find(({ id }) => id === hex(credentialId))?.name;

interface Approved {
  payment: string;
  at: number;
}

/** Null for orders that are harmless to repeat. */
const paymentOf = (vault: string, order: Order): string | null =>
  order.kind === "pay" || order.kind === "queue"
    ? [order.kind, vault, order.to, order.amount].join(" ")
    : null;

export function rememberApproval(vault: string, order: Order): void {
  const payment = paymentOf(vault, order);
  if (payment) add("approved", { payment, at: Date.now() });
}

/** Minutes since the same payment was approved here, or null. */
export function minutesSinceSame(vault: string, order: Order): number | null {
  const payment = paymentOf(vault, order);
  const last = read<Approved>("approved").findLast((approved) => approved.payment === payment);
  const age = last ? Date.now() - last.at : Infinity;
  return age < REPEAT_MS ? Math.floor(age / 60_000) : null;
}
