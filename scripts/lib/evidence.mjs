// Real npm signatures and Sigstore records, stored with the contract tests.
import { readFileSync } from "node:fs";
import { fromHex } from "@fusebell/core";

const table = (file) =>
  readFileSync(new URL(`../../contracts/registry/testdata/${file}`, import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("\t"));

const release = ([name, version, integrity, signature]) => ({
  name,
  version,
  integrity,
  signature: fromHex(signature),
});

/** npm's retired key, its current key, and signed releases that name their key by position. */
export function npmSignatures() {
  const [[header], ...rows] = table("npm_signatures.tsv");
  return {
    keys: header.slice(1).split(",").map(fromHex),
    releases: rows.map(([name, version, integrity, key, signature]) => ({
      ...release([name, version, integrity, signature]),
      key: Number(key),
    })),
  };
}

/** The key npm signs with today. It also signed every release in the two lists below. */
export const currentNpmKey = () => npmSignatures().keys[1];

/** Releases published by attackers. npm deleted them; only the public signatures remain. */
export const hijackedReleases = () => table("hijacked_releases.tsv").map(release);

/** Healthy releases with the record of the build that made them. */
export const builtReleases = () =>
  table("build_records.tsv").map((row) => {
    const [repository, certificate, loggedAt, logSignature, statement, signature] = row.slice(4);
    return {
      ...release(row),
      repository,
      proof: {
        certificate: fromHex(certificate),
        logged_at: BigInt(loggedAt),
        log_signature: fromHex(logSignature),
        statement: fromHex(statement),
        signature: fromHex(signature),
        log: 0,
      },
    };
  });

/** Healthy releases with npm's signed publish record. */
export const recordedReleases = () =>
  table("publish_records.tsv").map((row) => {
    const [envelopeHash, dsseSignature, time, index, timestamp] = row.slice(4);
    return {
      ...release(row),
      timeProof: {
        envelopeHash,
        dsseSignature,
        integratedTime: BigInt(time),
        logIndex: BigInt(index),
        signedEntryTimestamp: fromHex(timestamp),
      },
    };
  });
