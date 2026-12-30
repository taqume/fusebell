/** A smart account as the ledger keeps it, and an RPC that answers from it. */
import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer, recordId, scvStruct, settingsScVal, signerScVal } from "@fusebell/core";
import { Address, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";

export const contract = () => StrKey.encodeContract(randomBytes(32));
export const address = (value) => Address.fromString(value).toScVal();
const u32 = (value) => nativeToScVal(value, { type: "u32" });
const i128 = (value) => nativeToScVal(value, { type: "i128" });
const u64 = (value) => nativeToScVal(value, { type: "u64" });
const bytes = (value) => nativeToScVal(value, { type: "bytes" });
const text = (value) => nativeToScVal(value, { type: "string" });
const list = (values, convert) => xdr.ScVal.scvVec(values.map(convert));
export const variant = (name, ...values) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...values]);

export const ACCOUNT = contract();
export const POLICY = contract();
export const TOKEN = contract();
export const OTHER_POLICY = contract();
export const LATEST = 500;
/** The account numbers its policies. These are the two it knows. */
const POLICIES = [POLICY, OTHER_POLICY];
const VERIFIER = contract();
const external = (fill) => ({ kind: "external", verifier: VERIFIER, key: new Uint8Array(32).fill(fill) });
/** Its signers too. The owner has the first two devices and a backup, and a thief added the last. */
export const [PHONE, LAPTOP, BACKUP, THIEF] = [1, 2, 3, 4].map(external);
const SIGNERS = [PHONE, LAPTOP, BACKUP, THIEF];
export const SETTINGS = {
  registry: contract(),
  packages: [
    { name: "a", owner: contract() },
    { name: "b", owner: contract() },
  ],
  token: TOKEN,
  recipients: [contract()],
  dailyLimit: 100n,
  queueDelay: 60,
};

export const DEFAULT = variant("Default");
export const callTo = (target) => variant("CallContract", address(target));
export const MAIN = { id: 0, name: "main", type: DEFAULT, signers: [0, 1] };

function stored(key, val, owner = ACCOUNT) {
  const parts = {
    contract: Address.fromString(owner).toScAddress(),
    key,
    durability: xdr.ContractDataDurability.persistent,
  };
  return {
    key: xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(parts)).toXdr("base64"),
    xdr: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({ ...parts, ext: xdr.ExtensionPoint.v0(), val }),
    ).toXdr("base64"),
    lastModifiedLedgerSeq: 1,
  };
}

/** What an OpenZeppelin smart account with these rules keeps on the ledger. */
export function accountWith(rules, { count = rules.length, hidden = [] } = {}) {
  const nextId = Math.max(...rules.map(({ id }) => id)) + 1;
  const entry = (key, val) => new xdr.ScMapEntry({ key: variant(key), val: u32(val) });
  const instance = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm(new Uint8Array(32)),
      storage: [entry("Count", count), entry("NextId", nextId)],
    }),
  );
  return [
    stored(xdr.ScVal.scvLedgerKeyContractInstance(), instance),
    ...rules
      .filter(({ id }) => !hidden.includes(id))
      .map(({ id, name, type, signers, policies = [], validUntil }) =>
        stored(
          variant("ContextRuleData", u32(id)),
          scvStruct({
            name: text(name),
            context_type: type,
            valid_until: validUntil === undefined ? xdr.ScVal.scvVoid() : u32(validUntil),
            signer_ids: list(signers, u32),
            policy_ids: list(policies.map((policy) => POLICIES.indexOf(policy)), u32),
          }),
        ),
      ),
    ...POLICIES.map((policy, id) =>
      stored(variant("PolicyData", u32(id)), scvStruct({ policy: address(policy), count: u32(1) })),
    ),
    ...SIGNERS.map((signer, id) =>
      stored(variant("SignerData", u32(id)), scvStruct({ signer: signerScVal(signer), count: u32(1) })),
    ),
    ...rules
      .filter(({ settings }) => settings)
      .map(({ id, settings }) =>
        stored(variant("Settings", address(ACCOUNT), u32(id)), settingsScVal(settings), POLICY),
      ),
  ];
}

/** What the policy keeps about the main rule: what the owner knew, and what was spent in which hour. */
export function policyState({ incidents = 0, duringIncident = false, spending = [] } = {}) {
  const place = [address(ACCOUNT), u32(MAIN.id)];
  const seen = scvStruct({
    incidents: u32(incidents),
    at: u64(0),
    during_incident: xdr.ScVal.scvBool(duringIncident),
  });
  const hours = list(spending, ([hour, amount]) => xdr.ScVal.scvVec([u64(hour), i128(amount)]));
  return [stored(variant("Seen", ...place), seen, POLICY), stored(variant("Spending", ...place), hours, POLICY)];
}

/** What the registry keeps about a team's own package. */
export function recordOf({ name, owner }, { count = 0, open = false } = {}) {
  const id = bytes(recordId(name, owner));
  const status = scvStruct({
    count: u32(count),
    open: xdr.ScVal.scvBool(open),
    paid: xdr.ScVal.scvBool(false),
    pending: u32(0),
    retired: xdr.ScVal.scvBool(false),
  });
  return Object.entries({
    Rule: scvStruct({ fee: i128(0n), mode: variant("Own") }),
    Status: status,
    Baseline: bytes(new Uint8Array()),
  }).map(([key, val]) => stored(variant(key, id), val, SETTINGS.registry));
}

/** An RPC that answers from `ledger.entries`, which a test may replace on its way. */
export async function rpc(t, ledger) {
  const http = createHttpServer(async (request, response) => {
    const { id, params } = JSON.parse(await new Response(request).text());
    const found = ledger.entries.filter(({ key }) => params.keys.includes(key));
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({ jsonrpc: "2.0", id, result: { entries: found, latestLedger: LATEST } }),
    );
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const rpcUrl = `http://127.0.0.1:${http.address().port}`;
  return createServer({ rpcUrl }, { allowHttp: true });
}
