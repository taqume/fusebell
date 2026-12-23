/** Control characters, and the marks that reorder or break displayed text. */
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

/** Registry text is untrusted: drop such characters before printing it. */
export const clean = (value) => String(value).replace(UNSAFE, "");

/** JSON for a terminal: the same characters stay in the data, but escaped. */
export const toJson = (value, indent) =>
  JSON.stringify(value, null, indent)
    .split("\n")
    .map((line) =>
      line.replace(UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`),
    )
    .join("\n");

export const print = (...lines) => console.log(lines.map(clean).join("\n"));

/** Test money and most Stellar tokens have seven decimals. */
export function formatAmount(units) {
  const digits = units.toString().padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, "");
}

export function parseAmount(text) {
  const [, whole, fraction = ""] = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text ?? "") ?? [];
  const units = BigInt((whole ?? "0") + fraction.padEnd(7, "0"));
  if (units === 0n) throw new Error(`"${text}" is not an amount. Example: 50 or 0.5`);
  return units;
}

export const transactionLink = (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
