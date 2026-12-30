import {
  CALL_OPTIONS,
  CallRefused,
  SIGNATURE_LEDGERS,
  TESTNET,
  addSigner,
  buildBaseline,
  cancelPayment,
  encodeAssertion,
  explainRefusal,
  fromBase64,
  fromHex,
  invoke,
  isSameSigner,
  prepareVaultCall,
  queuePayment,
  readAccount,
  readQueue,
  readRecord,
  readWasmHash,
  registry as registryContract,
  removeSigner,
  renewVault,
  requestTestMoney,
  sendCall,
  setPackages,
  submit,
  transfer,
  utf8,
  vaultArguments,
  type AccountState,
  type QueuedPayment,
  type Receipt,
  type SignerId,
  type VaultSigner,
} from "@fusebell/core";
import { getNetwork, isConnected, requestAccess, signAuthEntry } from "@stellar/varial-sdk";
import { Address, Asset, Keypair, Operation, StrKey, hash, xdr } from "@stellar/stellar-sdk/base";
import type { AssembledTransaction } from "@stellar/stellar-sdk/contract";
import deployment from "../../../deployment.json";
import nx from "../data/nx-devkit-21.5.0.json";
import type { Approve } from "./approval.js";
import { Problem, type Message } from "./language.js";
import { REPLAY_WINDOW, server } from "./live.js";
import { saveVault, tabKeys, usableDevices, type Device, type Vault } from "./vault-store.js";

/** A vault with the visitor's own keys, and an incident of its own. Test keys of this tab pay all fees. */

const XLM = 10_000_000n;
const DEPOSIT = 2_000n * XLM;
const DAILY_LIMIT = 100n * XLM;
const QUEUE_DELAY = 86_400;
const BOUNTY = 50n * XLM;
/** Above the daily limit. */
export const PAYMENT = 500n * XLM;
/** Below the daily limit, so that only the lock can refuse it. */
export const SMALL_PAYMENT = 50n * XLM;
/** Bytes of an uncompressed P-256 key, at the end of its DER form. */
const POINT_LENGTH = 65;

// ---- Devices ----

export async function connectVarial(): Promise<Device> {
  if (!(await isConnected()).isConnected) {
    throw new Problem(
      "Varial is not installed in this browser. Use a trial key, or get Varial at",
      {},
      "https://varialwallet.com",
    );
  }
  const { address, error } = await requestAccess();
  if (error || !address) throw new Problem("Varial did not share an address.");
  const { networkPassphrase } = await getNetwork();
  if (networkPassphrase !== TESTNET.networkPassphrase) {
    throw new Problem("Switch Varial to Test Net, then connect again.");
  }
  return { kind: "account", address, wallet: "varial" };
}

/** A key that only this tab knows. */
export function makeTrialKey(): Device {
  const key = Keypair.random();
  tabKeys.set(key.publicKey(), key);
  return { kind: "account", address: key.publicKey(), wallet: "tab" };
}

async function signWithVarial(preimage: xdr.HashIdPreimage, address: string) {
  const { signedAuthEntry, error } = await signAuthEntry(preimage.toXdr("base64"), {
    networkPassphrase: TESTNET.networkPassphrase,
    address,
  });
  if (error || !signedAuthEntry) throw new Problem("Varial did not sign.");
  return { signature: fromBase64(signedAuthEntry), publicKey: address };
}

function identify(device: Device): SignerId {
  if (device.kind === "account") return { kind: "delegated", address: device.address };
  const { publicKey, credentialId } = device;
  // The verifier contract reads the public key and then the passkey's ID.
  const key = new Uint8Array([...publicKey.slice(-POINT_LENGTH), ...credentialId]);
  return { kind: "external", verifier: deployment.passkeyVerifier, key };
}

function signerOf(device: Device, approve: Approve): VaultSigner {
  const id = identify(device);
  if (id.kind === "delegated") {
    const { address } = id;
    const sign = tabKeys.get(address) ?? ((preimage: xdr.HashIdPreimage) => signWithVarial(preimage, address));
    return { ...id, sign };
  }
  const { name, credentialId } = device as Extract<Device, { kind: "passkey" }>;
  return {
    ...id,
    sign: (_digest: Uint8Array, request: Uint8Array) =>
      approve(name, async (page) => encodeAssertion(await page.sign(request, Uint8Array.from(credentialId)))),
  };
}

// ---- The package that gets hacked ----

/** The team of the followed package and its guard, played by keys of this tab. */
let cast: { team: Keypair; guard: Keypair } | null = null;

async function getCast() {
  cast ??= { team: Keypair.random(), guard: Keypair.random() };
  await Promise.all([ensureAccount(cast.team.publicKey()), ensureAccount(cast.guard.publicKey())]);
  return cast;
}

/** Whether this tab holds the team's key. After a reload it is gone. */
const isOurs = ({ watched }: Vault) => watched.owner === cast?.team.publicKey();

/** Stellar accepts signatures only from accounts that exist. */
async function ensureAccount(address: string): Promise<void> {
  if (!(await server.getAccount(address).catch(() => null))) await requestTestMoney(server, address);
}

function succeeded(receipt: Receipt): Receipt {
  if (!receipt.succeeded) throw new Problem("Transaction {hash} failed.", { hash: receipt.hash });
  return receipt;
}

async function callRegistry(
  source: Keypair,
  prepare: (client: registryContract.Client) => Promise<AssembledTransaction<unknown>>,
): Promise<Receipt> {
  const client = new registryContract.Client({
    contractId: deployment.replayRegistry,
    ...TESTNET,
    server,
    publicKey: source.publicKey(),
  });
  return succeeded(await sendCall(server, await prepare(client), source));
}

const recordOf = ({ watched }: Vault) => readRecord(server, deployment.replayRegistry, watched);

/** Gives the package a record of this visitor's own. An interrupted one is completed. */
async function openRecord(team: Keypair, guard: Keypair): Promise<Vault["watched"]> {
  const watched = { name: nx.name, owner: team.publicKey() };
  const record = { name: utf8(watched.name), owner: watched.owner };
  if (!(await readRecord(server, deployment.replayRegistry, watched))) {
    const rule = {
      ...record,
      repository: utf8(nx.repository),
      baseline: buildBaseline([nx.before]),
      fee: BOUNTY,
      window: BigInt(REPLAY_WINDOW),
    };
    await callRegistry(team, (client) => client.watch(rule, CALL_OPTIONS));
  }
  await callRegistry(team, (client) => client.guards({ ...record, list: [guard.publicKey()] }, CALL_OPTIONS));
  return watched;
}

// ---- The vault ----

/** A vault that was begun. Trying again goes on with it, so its address stays the same. */
let draft: { vault: Vault; salt: Uint8Array } | null = null;

/** The address that a new contract will have. */
function contractAddress(deployer: string, salt: Uint8Array): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(utf8(TESTNET.networkPassphrase)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: Address.fromString(deployer).toScAddress(), salt }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

export async function buildVault(devices: Device[]): Promise<Vault> {
  const { team, guard } = await getCast();
  if (!draft) {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    draft = {
      salt,
      vault: {
        address: contractAddress(guard.publicKey(), salt),
        policy: deployment.policy,
        devices,
        saved: Keypair.random().publicKey(),
        someone: Keypair.random().publicKey(),
        watched: { name: nx.name, owner: team.publicKey() },
        since: (await server.getLatestLedger()).sequence,
        funded: false,
      },
    };
  }
  const { vault, salt } = draft;
  if (!(await readWasmHash(server, vault.address))) {
    vault.devices = devices;
    const owners = devices.flatMap((device) => (device.kind === "account" ? [device.address] : []));
    await Promise.all([
      openRecord(team, guard),
      ...[vault.saved, vault.someone, ...owners].map(ensureAccount),
    ]);
    const settings = {
      registry: deployment.replayRegistry,
      packages: [vault.watched],
      token: deployment.token,
      recipients: [vault.saved],
      dailyLimit: DAILY_LIMIT,
      queueDelay: QUEUE_DELAY,
    };
    const operation = Operation.createCustomContract({
      address: Address.fromString(guard.publicKey()),
      wasmHash: fromHex(deployment.vaultWasm),
      constructorArgs: vaultArguments({ signers: devices.map(identify), policy: deployment.policy, settings }),
      salt,
    });
    succeeded(await invoke(server, TESTNET.networkPassphrase, guard, operation));
  }
  saveVault(vault);
  await depositOnce(vault, guard);
  draft = null;
  return vault;
}

const balanceOf = async ({ address }: Vault) => {
  const { balanceEntry } = await server.getSACBalance(address, Asset.native(), TESTNET.networkPassphrase);
  return BigInt(balanceEntry?.amount ?? 0);
};

async function depositOnce(vault: Vault, from: Keypair): Promise<void> {
  // An answer that got lost may have been a yes.
  if (!vault.funded && (await balanceOf(vault)) === 0n) {
    const deposit = { from: from.publicKey(), to: vault.address, amount: DEPOSIT };
    succeeded(await invoke(server, TESTNET.networkPassphrase, from, transfer(deployment.token, deposit)));
  }
  vault.funded = true;
  saveVault(vault);
}

export interface VaultState extends Pick<AccountState, "locked"> {
  /** In XLM. */
  balance: number;
  /** The package's incident is still open. */
  open: boolean;
  /** This tab can close the incident, or start one. */
  ours: boolean;
}

export async function readState(vault: Vault): Promise<VaultState> {
  const [balance, { locked, open }] = await Promise.all([
    balanceOf(vault),
    readAccount(server, { policy: deployment.policy, account: vault.address }),
  ]);
  return { balance: Number(balance / XLM), locked, open: open.length > 0, ours: isOurs(vault) };
}

/** Continues with a vault of an earlier visit, also with one that never got its money. */
export async function resumeVault(vault: Vault): Promise<void> {
  const [{ guard }, { signers }] = await Promise.all([
    getCast(),
    readAccount(server, { policy: deployment.policy, account: vault.address }),
  ]);
  // The ledger knows better which devices are left.
  vault.devices = vault.devices.filter((device) =>
    signers.some((stored) => isSameSigner(stored, identify(device))),
  );
  await depositOnce(vault, guard);
}

/** What the policy's refusals mean here. */
const REFUSALS: Record<string, Message> = {
  NotQueued: "The vault refuses: 500 is above the daily limit of 100 for one device.",
  Caution: "The vault refuses: a package it watches has an incident.",
  Incident: "The vault refuses: a package it watches has an incident.",
  IncidentOpen:
    "The vault refuses: a package it watches has an open incident. Until it is closed, cancel one payment at a time.",
  NotFound: "The vault refuses: this payment does not wait any more.",
};

/** The contracts said no, or the visitor took longer than the signatures are valid. */
async function sendOrder(
  vault: Vault,
  operation: xdr.Operation,
  devices: Device[],
  approve: Approve,
): Promise<string> {
  const { guard } = await getCast();
  const { sequence: before } = await server.getLatestLedger();
  try {
    const transaction = await prepareVaultCall(server, TESTNET.networkPassphrase, {
      vault: vault.address,
      source: guard.publicKey(),
      operation,
      signers: devices.map((device) => signerOf(device, approve)),
    });
    transaction.sign(guard);
    const receipt = await submit(server, transaction);
    if (!receipt.succeeded) throw new CallRefused(receipt.errors, receipt.hash, receipt.refusedBy);
    return receipt.hash;
  } catch (error) {
    if (!(error instanceof CallRefused) || error.errors.length) throw error;
    // The network's own word for signatures that ran out is "InvalidAction".
    const { sequence } = await server.getLatestLedger();
    if (sequence <= before + SIGNATURE_LEDGERS) throw error;
    throw new Problem("This took longer than five minutes, so the signatures ran out. Nothing was paid or changed. Start again.");
  }
}

/** Sends an order that `count` devices sign. */
async function order(vault: Vault, operation: xdr.Operation, count: 1 | 2, approve: Approve): Promise<string> {
  const devices = usableDevices(vault).slice(0, count);
  if (devices.length < count) {
    throw new Problem("This needs two devices, and only one is left here. With a backup, you could replace the other one.");
  }
  try {
    return await sendOrder(vault, operation, devices, approve);
  } catch (error) {
    const name = policyRefusal(error);
    const reason = name && REFUSALS[name];
    throw reason ? new Problem(reason) : error;
  }
}

function policyRefusal(error: unknown): string | null {
  if (!(error instanceof CallRefused)) return null;
  const { contract, name } = explainRefusal(error, deployment);
  return contract === "policy" ? name : null;
}

const payment = (vault: Vault, to: string, amount: bigint) =>
  transfer(deployment.token, { from: vault.address, to, amount });

export const pay = (vault: Vault, to: string, count: 1 | 2, approve: Approve): Promise<string> =>
  order(vault, payment(vault, to, PAYMENT), count, approve);

export type HackStep = { step: "hacked" | "rent"; hash: string } | { step: "refused" };

/**
 * The package's guard reports a hijack, and then a thief with one device tries to pay someone new.
 * After a reload, the team's key is gone. Then the vault first follows a new record.
 */
export async function hackPackage(vault: Vault, approve: Approve, report: (step: HackStep) => void): Promise<void> {
  const { team, guard } = await getCast();
  if (!isOurs(vault)) {
    const watched = await openRecord(team, guard);
    const move = { registry: deployment.replayRegistry, packages: [watched] };
    await order(vault, setPackages(vault.address, deployment.policy, move), 2, approve);
    vault.watched = watched;
    saveVault(vault);
  }
  const record = { name: utf8(vault.watched.name), owner: vault.watched.owner };
  if (!(await recordOf(vault))?.open) {
    const call = { ...record, guard: guard.publicKey() };
    const { hash } = await callRegistry(guard, (client) => client.panic(call, CALL_OPTIONS));
    report({ step: "hacked", hash });
  }
  const oneDevice = usableDevices(vault).slice(0, 1);
  const stolen = await sendOrder(vault, payment(vault, vault.someone, SMALL_PAYMENT), oneDevice, approve).catch(
    (error: unknown) => {
      if (policyRefusal(error) !== "Incident") throw error;
      return null;
    },
  );
  if (stolen) throw new Problem("The vault paid someone new although it is locked.");
  report({ step: "refused" });
  const hash = await order(vault, payment(vault, vault.saved, SMALL_PAYMENT), 1, approve);
  report({ step: "rent", hash });
}

/** The team closes the incident, and then both devices unlock the vault. */
export async function unlockVault(vault: Vault, approve: Approve): Promise<string> {
  const record = await recordOf(vault);
  if (record?.open) {
    if (!isOurs(vault)) {
      throw new Problem("The key of this package's team was in the tab that you closed, so nobody can close its incident. Both devices together still pay everyone. Forget this vault to start a new one.");
    }
    const { name, owner } = vault.watched;
    await callRegistry(cast!.team, (client) => client.clear({ name: utf8(name), owner }, CALL_OPTIONS));
  }
  return cancelAll(vault, approve);
}

/** Announces a payment to someone new. One device is enough. */
export const queue = (vault: Vault, approve: Approve): Promise<string> =>
  order(vault, queuePayment(vault.address, deployment.policy, { to: vault.someone, amount: PAYMENT }), 1, approve);

export const cancel = (
  vault: Vault,
  payment: Pick<QueuedPayment, "to" | "amount">,
  approve: Approve,
): Promise<string> => order(vault, cancelPayment(vault.address, deployment.policy, payment), 1, approve);

/** A renewal voids every payment announced before it. */
export async function cancelAll(vault: Vault, approve: Approve): Promise<string> {
  const incidents = (await recordOf(vault))?.count ?? 0;
  return order(vault, renewVault(vault.address, deployment.policy, incidents), 2, approve);
}

/**
 * Exchanges a lost device with two that are left: adds the new one, then removes the old one. The
 * new device needs no test here. A trial key is this tab's own, and the approval page can only make
 * passkeys that its verifier accepts.
 */
export async function replaceDevice(vault: Vault, lost: Device, fresh: Device, approve: Approve): Promise<void> {
  const left = usableDevices(vault).filter((device) => device !== lost && device !== fresh).slice(0, 2);
  if (left.length < 2) throw new Problem("Two other devices have to sign for that. This vault has no backup.");
  if (fresh.kind === "account") await ensureAccount(fresh.address);
  const readSigners = async () =>
    (await readAccount(server, { policy: deployment.policy, account: vault.address })).signers;
  const signers = await readSigners();
  if (!signers.some((stored) => isSameSigner(stored, identify(fresh)))) {
    await sendOrder(vault, addSigner(vault.address, identify(fresh)), left, approve);
  }
  if (!vault.devices.includes(fresh)) vault.devices = replaceIn(vault.devices, lost, [fresh, lost]);
  saveVault(vault);
  const old = signers.find((stored) => isSameSigner(stored, identify(lost)));
  if (old) await sendOrder(vault, removeSigner(vault.address, old.id), left, approve);
  vault.devices = vault.devices.filter((device) => device !== lost);
  saveVault(vault);
}

const replaceIn = (devices: Device[], old: Device, next: Device[]) =>
  devices.flatMap((device) => (device === old ? next : [device]));

export interface Waiting {
  payments: QueuedPayment[];
  /** The policy refuses a renewal until the incident is closed. */
  incidentOpen: boolean;
}

export async function readWaiting(vault: Vault): Promise<Waiting> {
  const [payments, record] = await Promise.all([
    readQueue(server, deployment.policy, vault.address, vault.since),
    recordOf(vault),
  ]);
  return { payments, incidentOpen: record?.open ?? false };
}
