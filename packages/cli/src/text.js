/** Registry text is untrusted: drop control characters before printing it. */
export const clean = (value) => String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, "");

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
