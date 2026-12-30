/**
 * Replaces `fetch` and the clock with the npm packages and registry records of the test in
 * `FAKE_WORLD`. The answers of the registry are real ledger entries. Transactions get no further
 * than the file in `log`.
 */
import { appendFileSync } from "node:fs";
import { buildBaseline, recordId, utf8 } from "@fusebell/core";
import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";

const {
  now,
  registry,
  packages,
  records = [],
  accounts = [],
  keys: npmKeys = [],
  answers = {},
  log,
  down,
} = JSON.parse(process.env.FAKE_WORLD);
const { persistent } = xdr.ContractDataDurability;
Date.now = () => Date.parse(now);

const symbol = (name) => xdr.ScVal.scvSymbol(name);
const variant = (name, ...values) => xdr.ScVal.scvVec([symbol(name), ...values]);
const bytes = (data) => nativeToScVal(data, { type: "bytes" });
const number = (value, type) => nativeToScVal(value, { type });
const struct = (fields) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((name) => new xdr.ScMapEntry({ key: symbol(name), val: fields[name] })),
  );

const contract = Address.fromString(registry).toScAddress();
const entries = new Map();
function store(key, val) {
  const place = { contract, key, durability: persistent };
  const ledgerKey = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(place));
  const ext = xdr.ExtensionPoint.v0();
  const data = xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext, ...place, val }));
  entries.set(ledgerKey.toXDR("base64"), data.toXDR("base64"));
}

const config = struct({
  approval_lag: number(900, "u64"),
  max_certificate_age: number(7_776_000, "u64"),
  min_window: number(1_800, "u64"),
  npm_key: bytes(new Uint8Array(65)),
  rekor_key: bytes(new Uint8Array(65)),
  token: Address.fromString(registry).toScVal(),
});
const instance = new xdr.ScContractInstance({
  executable: xdr.ContractExecutable.contractExecutableWasm(new Uint8Array(32)),
  storage: [new xdr.ScMapEntry({ key: variant("Config"), val: config })],
});
store(xdr.ScVal.scvLedgerKeyContractInstance(), xdr.ScVal.scvContractInstance(instance));

for (const { address, sequence = 1, thresholds = [0, 2, 2, 2], signers = [] } of accounts) {
  const accountId = Keypair.fromPublicKey(address).xdrAccountId();
  const entry = new xdr.AccountEntry({
    accountId,
    balance: 1_000_000_000n,
    seqNum: BigInt(sequence),
    numSubEntries: signers.length,
    inflationDest: null,
    flags: 0,
    homeDomain: "",
    thresholds: Uint8Array.from(thresholds),
    signers: signers.map((signer) => {
      const key = xdr.SignerKey.signerKeyTypeEd25519(StrKey.decodeEd25519PublicKey(signer));
      return new xdr.Signer({ key, weight: 1 });
    }),
    ext: xdr.AccountEntryExt.v0(),
  });
  const ledgerKey = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
  entries.set(ledgerKey.toXDR("base64"), xdr.LedgerEntryData.account(entry).toXDR("base64"));
}

for (const {
  name,
  owner,
  dependency,
  repository = "1",
  open = false,
  baseline = [],
  releases = {},
  keys = [],
} of records) {
  const id = bytes(recordId(name, owner));
  const mode = dependency ? variant("Dependency", number(1_800, "u64"), bytes(utf8(repository))) : variant("Own");
  store(variant("Rule", id), struct({ fee: number(1, "i128"), mode }));
  const status = { count: number(0, "u32"), pending: number(0, "u32") };
  const bool = (value) => xdr.ScVal.scvBool(value);
  store(variant("Status", id), struct({ ...status, open: bool(open), paid: bool(false), retired: bool(false) }));
  store(variant("Baseline", id), bytes(buildBaseline(baseline)));
  const added = keys.map((key) => struct({ key: bytes(Buffer.from(key, "hex")), since: number(1, "u64") }));
  if (added.length) store(variant("ExtraKeys", id), xdr.ScVal.scvVec(added));
  for (const [version, release] of Object.entries(releases)) {
    const { approvedAt, integrity } = release;
    const value = approvedAt
      ? variant("Approved", number(Date.parse(approvedAt) / 1_000, "u64"), bytes(utf8(integrity)))
      : integrity
        ? variant("Sound", bytes(utf8(integrity)))
        : variant("Violation");
    store(variant("Release", id, bytes(hash(utf8(version)))), value);
  }
}

globalThis.fetch = async (url, { body } = {}) => {
  const address = String(url);
  if (down?.some((host) => address.includes(host))) return new Response("busy", { status: 503 });
  if (!address.startsWith("https://registry.npmjs.org/")) {
    const { id, method, params } = JSON.parse(body);
    if (params.transaction) {
      appendFileSync(log, `${params.transaction}\n`);
      const error = { code: -32_600, message: `refused ${method}` };
      return Response.json({ jsonrpc: "2.0", id, error });
    }
    const found = params.keys.filter((key) => entries.has(key));
    const result = {
      latestLedger: 9,
      entries: found.map((key) => ({ key, xdr: entries.get(key), lastModifiedLedgerSeq: 1 })),
    };
    return Response.json({ jsonrpc: "2.0", id, result });
  }
  const name = address.replace("https://registry.npmjs.org/", "").replace("?write=true", "").replace("%2f", "/");
  if (name === "-/npm/v1/keys") return Response.json({ keys: npmKeys });
  if (Object.hasOwn(answers, name)) return Response.json(answers[name]);
  const { time, removed = [], recorded = [] } = packages[name] ?? {};
  if (!time) return new Response("{}", { status: 404 });
  const listed = Object.keys(time).filter((version) => !removed.includes(version));
  const versions = listed.map((version) => [
    version,
    {
      name,
      version,
      dist: {
        integrity: `sha512-${version}`,
        ...(recorded.includes(version) && { attestations: {} }),
      },
    },
  ]);
  return Response.json({ name, time, versions: Object.fromEntries(versions) });
};
