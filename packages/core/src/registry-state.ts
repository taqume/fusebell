import {
  Keypair,
  Operation,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { toHex, utf8 } from "./bytes.js";
import { recordId, versionDigest } from "./evidence.js";
import { contractDataKey, readEntries, readInstance, variant } from "./ledger-entries.js";

/**
 * Reads the registry's ledger entries directly. One request covers a whole package, while calling
 * the contract would take one simulation for every release.
 */

/** Seconds between a team's `leave` and its `withdraw`. */
export const WITHDRAWAL_NOTICE = 7 * 86_400;
/** Seconds after the notice in which `withdraw` works. Later it takes a new `leave`. */
export const WITHDRAWAL_TIME = 7 * 86_400;
/** Data entry under which a watcher keeps its heartbeat. */
const HEARTBEAT = "fusebell";
const HEARTBEAT_LENGTH = 64;

export interface PackageRef {
  name: string;
  /** Whose record to use. Several owners may watch the same package. */
  owner: string;
}

export interface RegistryConfig {
  /** npm's signing key the registry was deployed with. */
  npmKey: Uint8Array;
  rekorKey: Uint8Array<ArrayBuffer>;
  token: string;
  approvalLag: number;
  /** Oldest certificate, in seconds, that proves a build. */
  maxCertificateAge: number;
}

export interface RecordState {
  /** Challenge window in seconds for a dependency rule, null for the team's own package. */
  window: number | null;
  /** GitHub's number for the repository that builds the dependency. */
  repository: string | null;
  fee: bigint;
  pot: bigint;
  /** Proven incidents. Never decreases. */
  count: number;
  open: boolean;
  paid: boolean;
  /** Claims still inside their window. */
  pending: number;
  /** When the team announced to withdraw the bounty, in Unix seconds, or null. */
  leaving: number | null;
  /** npm keys the owner added. Each counts from `since`, in Unix seconds. */
  extraKeys: { key: Uint8Array; since: number }[];
  /** Certificate logs the owner added. Whoever holds such a key can refute any claim. */
  extraLogs: { key: Uint8Array; issuer: Uint8Array; since: number }[];
  /** Whether the owner ended this rule. It takes no new claims, for good. */
  retired: boolean;
  /** Tells whether a version existed before the record. */
  inBaseline: (version: string) => boolean;
}

export interface ReleaseState {
  /** Proven to be unauthorised. */
  violation: boolean;
  /** Integrity of the file that is proven to be the package's own, or null. */
  sound: string | null;
  approval: { at: number; integrity: string } | null;
  claim: { at: number; integrity: string; hunter: string; deposit: bigint } | null;
}

/** Everything the registry stores about a record itself. */
const RECORD_ENTRIES = ["Rule", "Status", "Pot", "Baseline", "ExtraKeys", "ExtraLogs", "Leaving"];

const text = (data: Uint8Array) => new TextDecoder().decode(data);
const bytes = (data: Uint8Array) => nativeToScVal(data, { type: "bytes" });

/** Ledger keys of a record, for paying its rent. Those without an entry do not exist yet. */
export function recordKeys(registry: string, { name, owner }: PackageRef): xdr.LedgerKey[] {
  const id = bytes(recordId(name, owner));
  return RECORD_ENTRIES.map((key) => contractDataKey(registry, variant(key, id)));
}

export async function readRegistryConfig(
  server: Server,
  registry: string,
): Promise<RegistryConfig> {
  const config = (await readInstance(server, registry))?.get("Config");
  if (!config) throw new Error(`${registry} is not a Fusebell registry`);
  const { npm_key, rekor_key, token, approval_lag, max_certificate_age } = config as {
    npm_key: Uint8Array;
    rekor_key: Uint8Array;
    token: string;
    approval_lag: bigint;
    max_certificate_age: bigint;
  };
  return {
    npmKey: npm_key,
    rekorKey: Uint8Array.from(rekor_key),
    token,
    approvalLag: Number(approval_lag),
    maxCertificateAge: Number(max_certificate_age),
  };
}

/** Returns null if nobody registered this package for this owner. */
export async function readRecord(
  server: Server,
  registry: string,
  { name, owner }: PackageRef,
): Promise<RecordState | null> {
  const id = bytes(recordId(name, owner));
  const keys = RECORD_ENTRIES.map((key) => variant(key, id));
  const [rule, status, pot, baseline, extraKeys, extraLogs, leaving] = (await readEntries(
    server,
    registry,
    keys,
  )) as [
    { fee: bigint; mode: ["Own"] | ["Dependency", bigint, Uint8Array] } | undefined,
    { count: number; open: boolean; paid: boolean; pending: number; retired: boolean } | undefined,
    bigint | undefined,
    Uint8Array | undefined,
    { key: Uint8Array; since: bigint }[] | undefined,
    { key: Uint8Array; issuer: Uint8Array; since: bigint }[] | undefined,
    bigint | undefined,
  ];
  if (!rule) return null;
  if (!status || !baseline) throw new Error(`The record of ${name} is incomplete or archived`);
  const [mode, window, repository] = rule.mode;
  if (mode === "Dependency" && !repository) {
    throw new Error(`The record of ${name} is in an older registry. Register it in the new one`);
  }

  const digests = new Set<string>();
  const length = versionDigest("").length;
  for (let at = 0; at < baseline.length; at += length) {
    digests.add(toHex(baseline.subarray(at, at + length)));
  }
  return {
    window: window === undefined ? null : Number(window),
    repository: repository ? text(repository) : null,
    fee: rule.fee,
    pot: pot ?? 0n,
    count: status.count,
    open: status.open,
    paid: status.paid,
    pending: status.pending,
    leaving: leaving === undefined ? null : Number(leaving),
    extraKeys: (extraKeys ?? []).map(({ key, since }) => ({ key, since: Number(since) })),
    extraLogs: (extraLogs ?? []).map((log) => ({ ...log, since: Number(log.since) })),
    retired: status.retired,
    inBaseline: (version) => digests.has(toHex(versionDigest(version))),
  };
}

export async function readReleases(
  server: Server,
  registry: string,
  { name, owner }: PackageRef,
  versions: string[],
): Promise<Map<string, ReleaseState>> {
  const id = bytes(recordId(name, owner));
  const keys = versions.flatMap((version) => {
    const digest = bytes(hash(utf8(version)));
    return [variant("Release", id, digest), variant("Claim", id, digest)];
  });
  const values = await readEntries(server, registry, keys);
  return new Map(
    versions.map((version, i) => {
      const release = values[2 * i] as
        | ["Violation"]
        | ["Sound", Uint8Array]
        | ["Approved", bigint, Uint8Array]
        | undefined;
      const claim = values[2 * i + 1] as
        | { at: bigint; integrity: Uint8Array; hunter: string; deposit: bigint }
        | undefined;
      return [
        version,
        {
          violation: release?.[0] === "Violation",
          sound: release?.[0] === "Sound" ? text(release[1]) : null,
          approval:
            release?.[0] === "Approved"
              ? { at: Number(release[1]), integrity: text(release[2]) }
              : null,
          claim: claim
            ? { ...claim, at: Number(claim.at), integrity: text(claim.integrity) }
            : null,
        },
      ];
    }),
  );
}

/** When the registry first saw this seal, in Unix seconds, or null if it is unknown or opened. */
export async function readSealTime(
  server: Server,
  registry: string,
  seal: Uint8Array,
): Promise<number | null> {
  const key = variant("Seal", bytes(seal));
  const { temporary } = xdr.ContractDataDurability;
  const place = contractDataKey(registry, key, temporary);
  const { entries, latestLedger } = await server.getLedgerEntries(place);
  if ((entries[0]?.liveUntilLedgerSeq ?? Infinity) < latestLedger) return null;
  const entry = entries[0]?.val;
  if (entry?.type !== "contractData") return null;
  return Number((scValToNative(entry.contractData.val) as [bigint, number])[0]);
}

/** A watcher's last sign of life. It lives in the watcher's own account, so it needs no server. */
export interface Heartbeat {
  at: Date;
  /** `ok`, or `degraded: ` and the reason. */
  status: string;
}

export function heartbeatOperation(status: string, at: Date): xdr.Operation {
  const value = `${Math.floor(at.getTime() / 1_000)} ${status}`;
  // The network counts bytes, and a reason may quote a package name.
  return Operation.manageData({
    name: HEARTBEAT,
    value: utf8(value.replace(/[^\x20-\x7e]/g, "?").slice(0, HEARTBEAT_LENGTH)),
  });
}

export async function readHeartbeat(server: Server, watcher: string): Promise<Heartbeat | null> {
  const key = xdr.LedgerKey.data(
    new xdr.LedgerKeyData({
      accountId: Keypair.fromPublicKey(watcher).xdrAccountId(),
      dataName: HEARTBEAT,
    }),
  );
  const { entries } = await server.getLedgerEntries(key);
  const entry = entries[0]?.val;
  if (entry?.type !== "data") return null;
  const [, seconds, status] = /^(\d+) (.*)$/.exec(text(entry.data.dataValue.toBytes())) ?? [];
  if (!seconds || !status) return null;
  return { at: new Date(Number(seconds) * 1_000), status };
}
