import {
  Address,
  Keypair,
  Operation,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { toHex, utf8 } from "./bytes.js";
import { recordId, versionDigest } from "./evidence.js";

/**
 * Reads the registry's ledger entries directly. One request covers a whole package, while calling
 * the contract would take one simulation for every release.
 */

/** Keys the RPC accepts in one request. */
const MAX_KEYS = 200;
/** Seconds between a team's `leave` and its `withdraw`. */
export const WITHDRAWAL_NOTICE = 7 * 86_400;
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
  /** Tells whether a version existed before the record. */
  inBaseline: (version: string) => boolean;
}

export interface ReleaseState {
  /** Reported, refuted or used for registration. */
  closed: boolean;
  approval: { at: number; integrity: string } | null;
  claim: { at: number; integrity: string; hunter: string; deposit: bigint } | null;
}

/** Everything the registry stores about a record itself. */
const RECORD_ENTRIES = ["Rule", "Status", "Pot", "Baseline", "ExtraKeys", "Leaving"];

const text = (data: Uint8Array) => new TextDecoder().decode(data);
const variant = (name: string, ...values: xdr.ScVal[]) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...values]);
const bytes = (data: Uint8Array) => nativeToScVal(data, { type: "bytes" });

function contractDataKey(
  contract: string,
  key: xdr.ScVal,
  durability = xdr.ContractDataDurability.persistent,
): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contract).toScAddress(),
      key,
      durability,
    }),
  );
}

/** Ledger keys of a record, for paying its rent. Those without an entry do not exist yet. */
export function recordKeys(registry: string, { name, owner }: PackageRef): xdr.LedgerKey[] {
  const id = bytes(recordId(name, owner));
  return RECORD_ENTRIES.map((key) => contractDataKey(registry, variant(key, id)));
}

/** Reads contract data entries. The result has the order of `keys`, with undefined for gaps. */
async function readEntries(
  server: Server,
  contract: string,
  keys: xdr.ScVal[],
): Promise<unknown[]> {
  const found = new Map<string, unknown>();
  for (let at = 0; at < keys.length; at += MAX_KEYS) {
    const wanted = keys.slice(at, at + MAX_KEYS).map((key) => contractDataKey(contract, key));
    const { entries } = await server.getLedgerEntries(...wanted);
    for (const { val } of entries) {
      if (val.type !== "contractData") continue;
      found.set(toHex(val.contractData.key.toXdr()), scValToNative(val.contractData.val));
    }
  }
  return keys.map((key) => found.get(toHex(key.toXdr())));
}

export async function readRegistryConfig(
  server: Server,
  registry: string,
): Promise<RegistryConfig> {
  const instance = xdr.ScVal.scvLedgerKeyContractInstance();
  const { entries } = await server.getLedgerEntries(contractDataKey(registry, instance));
  const entry = entries[0]?.val;
  const value = entry?.type === "contractData" ? entry.contractData.val : null;
  const config =
    value?.type === "scvContractInstance" &&
    value.instance.storage?.find(({ key }) => (scValToNative(key) as string[])[0] === "Config");
  if (!config) throw new Error(`${registry} is not a Fusebell registry`);
  const { npm_key, rekor_key, token, approval_lag } = scValToNative(config.val) as {
    npm_key: Uint8Array;
    rekor_key: Uint8Array;
    token: string;
    approval_lag: bigint;
  };
  return {
    npmKey: npm_key,
    rekorKey: Uint8Array.from(rekor_key),
    token,
    approvalLag: Number(approval_lag),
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
  const [rule, status, pot, baseline, extraKeys, leaving] = (await readEntries(
    server,
    registry,
    keys,
  )) as [
    { fee: bigint; mode: ["Own"] | ["Dependency", bigint, Uint8Array] } | undefined,
    { count: number; open: boolean; paid: boolean; pending: number } | undefined,
    bigint | undefined,
    Uint8Array | undefined,
    { key: Uint8Array; since: bigint }[] | undefined,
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
  const keys = versions.flatMap((version) => [
    variant("Release", id, bytes(utf8(version))),
    variant("Claim", id, bytes(utf8(version))),
  ]);
  const values = await readEntries(server, registry, keys);
  return new Map(
    versions.map((version, i) => {
      const release = values[2 * i] as ["Closed"] | ["Approved", bigint, Uint8Array] | undefined;
      const claim = values[2 * i + 1] as
        | { at: bigint; integrity: Uint8Array; hunter: string; deposit: bigint }
        | undefined;
      return [
        version,
        {
          closed: release?.[0] === "Closed",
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
  const { entries } = await server.getLedgerEntries(contractDataKey(registry, key, temporary));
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
