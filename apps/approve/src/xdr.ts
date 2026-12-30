/**
 * Decodes a Stellar authorization request without any library. The page shows what this decoder
 * read, so it accepts exactly one form of every value and refuses everything it does not know.
 */

import { Refusal } from "./language.js";

export type Value =
  | { type: "void"; value: null }
  | { type: "u32"; value: number }
  | { type: "u64"; value: bigint }
  | { type: "bytes"; value: Uint8Array }
  | { type: "string"; value: Uint8Array }
  | { type: "i128"; value: bigint }
  | { type: "symbol"; value: string }
  | { type: "address"; value: string }
  | { type: "vec"; value: Value[] }
  | { type: "map"; value: Record<string, Value> };

export interface Call {
  contract: string;
  method: string;
  args: Value[];
}

export interface AuthorizationRequest {
  networkId: Uint8Array;
  /** First ledger in which the signature is no longer valid, minus one. */
  expirationLedger: number;
  /** The account whose approval is asked for. */
  account: string;
  call: Call;
}

const AUTHORIZATION_WITH_ADDRESS = 10;
const CONTRACT_CALL = 0;
const MAX_DEPTH = 4;
/** The policy takes up to 50 saved recipients. */
const MAX_ITEMS = 50;
const MAX_BYTES = 4_096;

class Reader {
  private at = 0;
  private readonly view: DataView;

  constructor(private readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  bytes(length: number): Uint8Array {
    if (length > this.data.length - this.at) throw new Refusal("The request ends too early");
    this.at += length;
    return this.data.slice(this.at - length, this.at);
  }

  u32(): number {
    this.bytes(4);
    return this.view.getUint32(this.at - 4);
  }

  u64(): bigint {
    this.bytes(8);
    return this.view.getBigUint64(this.at - 8);
  }

  i64(): bigint {
    return BigInt.asIntN(64, this.u64());
  }

  count(): number {
    const count = this.u32();
    if (count > MAX_ITEMS) throw new Refusal("The request is too large");
    return count;
  }

  symbol(): string {
    const length = this.u32();
    if (length > 32) throw new Refusal("A name is too long");
    const text = String.fromCharCode(...this.bytes(length));
    if (!/^[A-Za-z0-9_]*$/.test(text)) throw new Refusal("A name has forbidden characters");
    this.padding(length);
    return text;
  }

  opaque(): Uint8Array {
    const length = this.u32();
    if (length > MAX_BYTES) throw new Refusal("The request is too large");
    const data = this.bytes(length);
    this.padding(length);
    return data;
  }

  private padding(length: number): void {
    const padding = this.bytes((4 - (length % 4)) % 4);
    if (padding.some((byte) => byte !== 0)) throw new Refusal("The padding is not empty");
  }

  end(): void {
    if (this.at !== this.data.length) throw new Refusal("The request has extra data");
  }
}

export function decodeRequest(preimage: Uint8Array): AuthorizationRequest {
  const reader = new Reader(preimage);
  if (reader.u32() !== AUTHORIZATION_WITH_ADDRESS) {
    throw new Refusal("This is not an account authorization");
  }
  const networkId = reader.bytes(32);
  reader.i64(); // The nonce only makes the request unique.
  const expirationLedger = reader.u32();
  const account = readAddress(reader);
  if (reader.u32() !== CONTRACT_CALL) throw new Refusal("This does not call a contract");
  const contract = readAddress(reader);
  const method = reader.symbol();
  const args = Array.from({ length: reader.count() }, () => readValue(reader, 0));
  if (reader.u32() !== 0) throw new Refusal("The request hides further calls");
  reader.end();
  return { networkId, expirationLedger, account, call: { contract, method, args } };
}

function readValue(reader: Reader, depth: number): Value {
  const type = reader.u32();
  switch (type) {
    case 1:
      return { type: "void", value: null };
    case 3:
      return { type: "u32", value: reader.u32() };
    case 5:
      return { type: "u64", value: reader.u64() };
    case 10: {
      const high = reader.i64();
      return { type: "i128", value: (high << 64n) + reader.u64() };
    }
    case 13:
      return { type: "bytes", value: reader.opaque() };
    case 14:
      return { type: "string", value: reader.opaque() };
    case 15:
      return { type: "symbol", value: reader.symbol() };
    case 16: {
      if (reader.u32() !== 1 || depth === MAX_DEPTH) throw new Refusal("A list is malformed");
      return {
        type: "vec",
        value: Array.from({ length: reader.count() }, () => readValue(reader, depth + 1)),
      };
    }
    case 17: {
      if (reader.u32() !== 1 || depth === MAX_DEPTH) throw new Refusal("A list is malformed");
      const fields: [string, Value][] = [];
      for (let left = reader.count(); left > 0; left--) {
        const name = readValue(reader, depth + 1);
        // Stellar sorts them. Two of one name, or another order, would show something else.
        if (name.type !== "symbol" || (fields.at(-1)?.[0] ?? "") >= name.value) {
          throw new Refusal("A list is malformed");
        }
        fields.push([name.value, readValue(reader, depth + 1)]);
      }
      return { type: "map", value: Object.fromEntries(fields) };
    }
    case 18:
      return { type: "address", value: readAddress(reader) };
    default:
      throw new Refusal("The request contains a value this page cannot show (type {type})", { type });
  }
}

const CONTRACT_DATA = 6;
const PERSISTENT = 1;

/** What a contract stores under one key, as the RPC returns it. */
export function decodeEntry(data: Uint8Array, contract: string): Value {
  const reader = new Reader(data);
  const isExpected =
    reader.u32() === CONTRACT_DATA && reader.u32() === 0 && readAddress(reader) === contract;
  if (!isExpected) throw new Refusal("The ledger gave an unexpected answer");
  readValue(reader, 0);
  if (reader.u32() !== PERSISTENT) throw new Refusal("The ledger gave an unexpected answer");
  const value = readValue(reader, 0);
  reader.end();
  return value;
}

/** The ledger's key for `Name(number)` in the storage of a contract. */
export const entryKey = (contract: string, name: string, number: number): Uint8Array =>
  Uint8Array.from([
    ...[...u32(CONTRACT_DATA), ...u32(1), ...keyBytes(contract)],
    ...[...u32(16), ...u32(1), ...u32(2), ...symbol(name), ...u32(3), ...u32(number)],
    ...u32(PERSISTENT),
  ]);

const VERSION = { account: 6 << 3, contract: 2 << 3, muxed: 12 << 3 };

function readAddress(reader: Reader): string {
  const type = reader.u32();
  switch (type) {
    case 0:
      if (reader.u32() !== 0) throw new Refusal("Unknown key type");
      return encodeAddress(VERSION.account, reader.bytes(32));
    case 1:
      return encodeAddress(VERSION.contract, reader.bytes(32));
    case 2: {
      // An exchange tells its customers apart by this number, so it stays part of the address.
      const id = reader.bytes(8);
      return encodeAddress(VERSION.muxed, new Uint8Array([...reader.bytes(32), ...id]));
    }
    default:
      throw new Refusal("Unknown address type {type}", { type });
  }
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function encodeAddress(version: number, payload: Uint8Array): string {
  const body = [version, ...payload];
  const checksum = crc16(body);
  body.push(checksum & 0xff, checksum >> 8);
  let text = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of body) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += ALPHABET[(buffer >> bits) & 31];
    }
    buffer &= 31;
  }
  return bits ? text + ALPHABET[(buffer << (5 - bits)) & 31] : text;
}

function crc16(data: number[]): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return crc;
}

/** The 32 bytes in an address. Used only on addresses this file encoded. */
function keyBytes(address: string): Uint8Array {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const letter of address) {
    buffer = ((buffer << 5) | ALPHABET.indexOf(letter)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out.slice(1, 33));
}

/** An `M...` address from the two parts that the policy stores. */
export function withNumber(address: string, id: bigint): string {
  const number = new Uint8Array(8);
  new DataView(number.buffer).setBigUint64(0, id);
  return encodeAddress(VERSION.muxed, new Uint8Array([...keyBytes(address), ...number]));
}

const u32 = (value: number) => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
const symbol = (name: string) => [
  ...u32(15),
  ...u32(name.length),
  ...Array.from(name, (letter) => letter.charCodeAt(0)),
  ...new Array<number>((4 - (name.length % 4)) % 4).fill(0),
];

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(data)));
}

/**
 * The digest the vault expects from its second device:
 * `sha256(XDR({ account, context_rule_ids: [rule], signature_payload }))`.
 */
export async function approvalDigest(
  preimage: Uint8Array,
  account: string,
  rule: number,
): Promise<Uint8Array> {
  const payload = await sha256(preimage);
  return sha256(
    Uint8Array.from([
      ...[...u32(17), ...u32(1), ...u32(3)],
      ...[...symbol("account"), ...u32(18), ...u32(1), ...keyBytes(account)],
      ...[...symbol("context_rule_ids"), ...u32(16), ...u32(1), ...u32(1), ...u32(3), ...u32(rule)],
      ...[...symbol("signature_payload"), ...u32(13), ...u32(32), ...payload],
    ]),
  );
}
