import {
  Address,
  Contract,
  Operation,
  authorizeInvocation,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk/base";
import { Api, type Server } from "@stellar/stellar-sdk/rpc";
import { readAllowances, type Allowance } from "./allowances.js";
import { toHex, utf8 } from "./bytes.js";
import { readEntries, variant } from "./ledger-entries.js";
import { explainRefusal, type Deployment, type Refusal } from "./refusal.js";
import { readRecord, type PackageRef } from "./registry-state.js";
import {
  OpenRules,
  UnknownDevices,
  checkOtherRules,
  isSameSigner,
  readRules,
  readSettings,
  sameSettings,
  type AccountRule,
  type OpenRule,
  type StoredSigner,
} from "./rules.js";
import { CallRefused, buildTransaction, prepareVaultCall, refusalOf, type Receipt } from "./stellar.js";
import {
  addPolicy,
  addSigner,
  removeRule,
  removeSigner,
  transfer,
  withdrawAllowance,
  type VaultSettings,
} from "./vault-calls.js";
import { MAIN_RULE, scvStruct, signerScVal, type SignerId, type VaultSigner } from "./vault.js";

/** What a wallet needs to subscribe its users' accounts and to show their state. */

/** An account and the way to send its transactions. */
export interface Connection {
  server: Server;
  networkPassphrase: string;
  /** The OpenZeppelin smart account. */
  account: string;
  /** Pays the network fees. Your wallet's relayer, or any other funded account. */
  source: string;
  /** Adds the signature of `source`, sends the transaction and waits for its ledger. */
  send: (transaction: Transaction) => Promise<Receipt>;
  /** The rule that carries the policy, `MAIN_RULE` if left out. */
  rule?: number;
}

const address = (value: string) => Address.fromString(value).toScVal();
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
const bytes = (data: Uint8Array) => nativeToScVal(data, { type: "bytes" });

/** Starts the text a new device signs to show that it works. No account takes it for an order. */
export const DEVICE_TEST = "Fusebell device test ";
/** Ledgers in which a test signature counts. It is never sent. */
const TEST_LEDGERS = 60;

/** A new device cannot sign for this account, so it was not added. */
export class DeviceRefused extends Error {
  constructor(
    readonly refusal: Refusal | null,
    detail: string,
  ) {
    super(`The new device cannot sign for this account and was not added. ${refusal?.text ?? detail}`);
    this.name = "DeviceRefused";
  }
}

/**
 * Lets a new device sign a random text and asks the network whether its signature counts. Nothing
 * is sent.
 *
 * An account asks nothing of this kind itself. A passkey that belongs to another site than its
 * verifier's is added without a complaint, and from then on the account waits for a signature that
 * nobody can give.
 */
export async function testSigner(
  { server, networkPassphrase, source }: Pick<Connection, "server" | "networkPassphrase" | "source">,
  signer: VaultSigner,
  deployment: Deployment,
): Promise<void> {
  const operation =
    signer.kind === "external"
      ? await signTestText(signer)
      : await signEmptyTransfer(server, networkPassphrase, signer, deployment.token);
  const draft = await buildTransaction(server, networkPassphrase, source, operation);
  const answer = await server.simulateTransaction(draft);
  if (Api.isSimulationError(answer)) {
    const refusal = refusalOf(answer);
    throw new DeviceRefused(
      refusal.errors.length ? explainRefusal(refusal, deployment) : null,
      refusal.message,
    );
  }
  const value = answer.result && scValToNative(answer.result.retval);
  if (signer.kind === "external" && value !== true) {
    throw new DeviceRefused(null, "Its verifier does not accept the signature.");
  }
}

async function signTestText(signer: Extract<VaultSigner, { kind: "external" }>): Promise<xdr.Operation> {
  const text = utf8(DEVICE_TEST + toHex(crypto.getRandomValues(new Uint8Array(32))));
  const digest = hash(text);
  const proof = await signer.sign(digest, text);
  return new Contract(signer.verifier).call("verify", bytes(digest), bytes(signer.key), bytes(proof));
}

/** An account has no verifier, so it signs a transfer of nothing to itself. */
async function signEmptyTransfer(
  server: Server,
  networkPassphrase: string,
  signer: Extract<VaultSigner, { kind: "delegated" }>,
  token: string,
): Promise<xdr.Operation> {
  const { address: own } = signer;
  const call = transfer(token, { from: own, to: own, amount: 0n });
  const { body } = call;
  if (body.type !== "invokeHostFunction") throw new Error("Expected a contract call");
  const { hostFunction } = body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("Expected a contract call");
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      hostFunction.invokeContract,
    ),
    subInvocations: [],
  });
  const { sequence } = await server.getLatestLedger();
  const auth = await authorizeInvocation({
    signer: signer.sign,
    validUntilLedgerSeq: sequence + TEST_LEDGERS,
    invocation,
    publicKey: own,
    networkPassphrase,
  });
  return Operation.invokeHostFunction({ func: hostFunction, auth: [auth] });
}

/** Sends a call that the account's rule has to allow. Throws `CallRefused` if it does not. */
export async function sendAccountCall(
  connection: Connection,
  operation: xdr.Operation,
  signers: VaultSigner[],
): Promise<Receipt> {
  const { server, networkPassphrase, account, source, send, rule = MAIN_RULE } = connection;
  const call = { vault: account, source, operation, signers, rule };
  const receipt = await send(await prepareVaultCall(server, networkPassphrase, call));
  if (receipt.succeeded) return receipt;
  throw new CallRefused(receipt.errors, `Transaction ${receipt.hash} failed`, receipt.refusedBy);
}

export interface Findings {
  /** Rules that avoid the devices or the policy. */
  rules: OpenRule[];
  /** Who may withdraw the token without any device. See `Allowances.since` for the limits. */
  allowances: Allowance[];
}

export interface SubscribeOptions {
  deployment: Deployment;
  settings: VaultSettings;
  /** The devices of the account today, able to sign. */
  signers: VaultSigner[];
  /** The second device. */
  newSigner: VaultSigner;
  /** Further devices the owner knows, such as a backup that is not at hand. */
  known?: SignerId[];
  /** Contracts and accounts that the owner may have given an allowance to. */
  spenders?: string[];
  /**
   * Shows the owner what would remain a way around the policy, if there is any. Says whether to
   * close the rules, and which allowances to take back.
   */
  review: (findings: Findings) => Promise<Decision> | Decision;
}

export interface Decision {
  close: boolean;
  withdraw: Allowance[];
}

/**
 * Subscribes an existing account: tests the new device, adds it, closes ways around the policy and
 * adds the policy. A run that stopped half way can be repeated, and does only what is missing.
 *
 * Throws `DeviceRefused` before anything has changed if the new device cannot sign. Throws
 * `OpenRules` if the owner keeps a rule open. The account has two devices by then and no policy, so
 * it asks for both. Returns the allowances that remain.
 */
export async function subscribe(
  connection: Connection,
  options: SubscribeOptions,
): Promise<{ allowances: Allowance[]; since: number }> {
  const { server, account, rule: main = MAIN_RULE } = connection;
  const { deployment, settings, signers, newSigner, known = [], spenders = [], review } = options;
  const { policy, token } = deployment;
  const owned = [...signers, newSigner, ...known];
  const watched = { policy, token, signers: owned, settings, rule: main };
  const readMain = async () => {
    const found = (await readRules(server, account)).rules.find(({ id }) => id === main);
    if (!found) throw new Error(`${account} has no rule ${main}`);
    return found;
  };

  const before = await readMain();
  const strangers = before.signers.filter((stored) => !owned.some((own) => isSameSigner(own, stored)));
  if (strangers.length) throw new UnknownDevices(strangers);
  if (!before.signers.some((stored) => isSameSigner(stored, newSigner))) {
    await testSigner(connection, newSigner, deployment);
    await sendAccountCall(connection, addSigner(account, newSigner, main), signers);
  }

  const both = [...signers, newSigner];
  const rules = await checkOtherRules(server, account, watched).then(
    () => [],
    (error: unknown) => {
      if (!(error instanceof OpenRules)) throw error;
      return error.rules;
    },
  );
  const { found: allowances } = await readAllowances(server, token, account, spenders);
  if (rules.length || allowances.length) {
    const { close, withdraw } = await review({ rules, allowances });
    // One that cannot be judged from outside may be there for a reason. Its owner has to look.
    if (rules.length && (!close || rules.some(({ certain }) => !certain))) throw new OpenRules(rules);
    // One after another: each is a transaction of its own that both devices sign.
    for (const { id } of rules) await sendAccountCall(connection, removeRule(account, id, main), both);
    for (const { spender } of withdraw) {
      await sendAccountCall(connection, withdrawAllowance(token, account, spender), both);
    }
  }

  const installed = before.policies.includes(policy) && (await readSettings(server, policy, account, main));
  if (installed && !sameSettings(installed, settings)) {
    throw new Error("The account follows other settings already. Change them instead of subscribing again");
  }
  if (!installed) await sendAccountCall(connection, addPolicy(account, policy, settings, main), both);
  // Until now, one device could still add a rule or an allowance. From here on it cannot.
  await checkOtherRules(server, account, watched);
  const { found, since } = await readAllowances(server, token, account, spenders);
  return { allowances: found, since };
}

/**
 * Exchanges a device: tests the new one, adds it, then removes the old one. In the other order the
 * account would be left with one device. `signers` are two that still work, without the old one if
 * it is lost.
 */
export async function replaceSigner(
  connection: Connection,
  {
    signers,
    oldSigner,
    newSigner,
    deployment,
  }: { signers: VaultSigner[]; oldSigner: SignerId; newSigner: VaultSigner; deployment: Deployment },
): Promise<void> {
  const { server, account, rule: main = MAIN_RULE } = connection;
  const readSigners = async () =>
    (await readRules(server, account)).rules.find(({ id }) => id === main)?.signers ?? [];
  const find = (list: StoredSigner[], signer: SignerId) => list.find((stored) => isSameSigner(stored, signer));
  const stored = await readSigners();
  const old = find(stored, oldSigner);
  if (!old) throw new Error("The account does not know the device to replace");
  if (!find(stored, newSigner)) {
    await testSigner(connection, newSigner, deployment);
    await sendAccountCall(connection, addSigner(account, newSigner, main), signers);
  }
  await sendAccountCall(connection, removeSigner(account, old.id, main), signers);
}

export interface AccountState {
  signers: StoredSigner[];
  settings: VaultSettings;
  /** One device can pay only saved recipients until two devices renew the account. */
  locked: boolean;
  /** Packages with an incident that their team has not closed. Until then nobody can unlock. */
  open: PackageRef[];
  /** Packages with an undecided claim. One device pays only saved recipients meanwhile. */
  accused: PackageRef[];
  /** Sum of all incidents so far, which `renewVault` has to name. */
  incidents: number;
  /** What one device may still send to new recipients within 24 hours. */
  limitLeft: bigint;
}

/** Hours after which a payment stops counting against the limit. */
const LIMIT_HOURS = 24;

/** Reads what an account's screen shows. Throws if this rule does not carry the policy. */
export async function readAccount(
  server: Server,
  { policy, account, rule = MAIN_RULE }: { policy: string; account: string; rule?: number },
): Promise<AccountState> {
  const place = [address(account), u32(rule)];
  const [{ rules }, settings, [seen, spending]] = await Promise.all([
    readRules(server, account),
    readSettings(server, policy, account, rule),
    readEntries(server, policy, [variant("Seen", ...place), variant("Spending", ...place)]) as Promise<
      [{ incidents: number; during_incident: boolean } | undefined, [bigint, bigint][] | undefined]
    >,
  ]);
  const stored = rules.find(({ id }) => id === rule);
  if (!stored?.policies.includes(policy) || !settings || !seen) {
    throw new Error(`Rule ${rule} of ${account} does not carry this policy`);
  }
  const { registry, packages, dailyLimit } = settings;
  const records = await Promise.all(packages.map((ref) => readRecord(server, registry, ref)));
  const missing = packages.find((_, i) => !records[i]);
  if (missing) throw new Error(`The record of ${missing.name} cannot be read`);
  const open = packages.filter((_, i) => records[i]!.open);
  const incidents = records.reduce((sum, record) => sum + record!.count, 0);
  const hour = Math.floor(Date.now() / 3_600_000);
  const spent = (spending ?? [])
    .filter(([at]) => Number(at) + LIMIT_HOURS >= hour)
    .reduce((sum, [, amount]) => sum + amount, 0n);
  return {
    signers: stored.signers,
    settings,
    locked: open.length > 0 || incidents > seen.incidents || seen.during_incident,
    open,
    accused: packages.filter((_, i) => records[i]!.pending > 0),
    incidents,
    limitLeft: spent < dailyLimit ? dailyLimit - spent : 0n,
  };
}

export interface Preview {
  /** How many devices the payment needs now, or null if it is refused with any number. */
  devices: 1 | 2 | null;
  /** Why fewer devices are not enough, or why the payment is refused. */
  refusal: Refusal | null;
}

/**
 * Asks the contracts how many devices a payment needs right now, before any device has to sign.
 * The policy itself answers, so the rules live in one place.
 */
export async function previewPayment(
  { server, networkPassphrase, account, source, rule = MAIN_RULE }: Omit<Connection, "send">,
  payment: { to: string; amount: bigint },
  deployment: Deployment,
): Promise<Preview> {
  const { token, policy } = deployment;
  const ask = async (operation: xdr.Operation): Promise<Refusal | null> => {
    const draft = await buildTransaction(server, networkPassphrase, source, operation);
    const answer = await server.simulateTransaction(draft);
    if (!Api.isSimulationError(answer)) return null;
    const refused = refusalOf(answer);
    // Anything else says nothing about the payment, such as a server that cannot answer.
    if (!refused.errors.length) throw refused;
    return explainRefusal(refused, deployment);
  };
  const { rules } = await readRules(server, account);
  const stored = rules.find(({ id }) => id === rule);
  if (!stored?.policies.includes(policy)) {
    throw new Error(`Rule ${rule} of ${account} does not carry this policy`);
  }
  const details = { from: account, ...payment };
  const impossible = await ask(transfer(token, details));
  if (impossible) return { devices: null, refusal: impossible };
  const [one, two] = [1, 2].map((count) => enforce(policy, account, stored, token, details, count));
  const refusal = await ask(one!);
  if (!refusal) return { devices: 1, refusal: null };
  const second = await ask(two!);
  return second ? { devices: null, refusal: second } : { devices: 2, refusal };
}

/** The question the account puts to its policy while it checks the signatures of `count` devices. */
function enforce(
  policy: string,
  account: string,
  rule: AccountRule,
  token: string,
  { from, to, amount }: { from: string; to: string; amount: bigint },
  count: number,
): xdr.Operation {
  const list = xdr.ScVal.scvVec;
  const signers = rule.signers.map(signerScVal);
  const call = scvStruct({
    contract: address(token),
    fn_name: xdr.ScVal.scvSymbol("transfer"),
    args: list([address(from), address(to), nativeToScVal(amount, { type: "i128" })]),
  });
  const kind = rule.target ? [xdr.ScVal.scvSymbol(rule.kind), address(rule.target)] : [xdr.ScVal.scvSymbol(rule.kind)];
  const contextRule = scvStruct({
    id: u32(rule.id),
    context_type: list(kind),
    name: nativeToScVal(rule.name, { type: "string" }),
    signers: list(signers),
    signer_ids: list(rule.signers.map(({ id }) => u32(id))),
    policies: list([address(policy)]),
    policy_ids: list([u32(0)]),
    valid_until: rule.validUntil === null ? xdr.ScVal.scvVoid() : u32(rule.validUntil),
  });
  return new Contract(policy).call(
    "enforce",
    list([xdr.ScVal.scvSymbol("Contract"), call]),
    list(signers.slice(0, count)),
    contextRule,
    address(account),
  );
}
