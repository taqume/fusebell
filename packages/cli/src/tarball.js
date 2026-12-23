import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const BLOCK = 512;

export function integrityOf(path) {
  return `sha512-${createHash("sha512").update(readFileSync(path)).digest("base64")}`;
}

/** Reads the files of an npm package without unpacking it to disk. */
export function readTarball(path) {
  const data = gunzipSync(readFileSync(path));
  const files = new Map();
  let longName = null;
  for (let at = 0; at + BLOCK <= data.length && data[at] !== 0; ) {
    const field = (offset, length) =>
      data.toString("utf8", at + offset, at + offset + length).split("\0", 1)[0];
    const size = parseInt(field(124, 12).trim(), 8);
    if (!(size >= 0)) throw new Error("The package file is damaged");
    const type = field(156, 1);
    const content = data.subarray(at + BLOCK, at + BLOCK + size);
    if (type === "x") {
      longName = /\d+ path=(.*)\n/.exec(content.toString("utf8"))?.[1] ?? null;
    } else if (type === "0" || type === "") {
      const prefix = field(345, 155);
      const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
      files.set(name.replace(/^[^/]+\//, ""), content);
      longName = null;
    }
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return files;
}
