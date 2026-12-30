import {
  CallRefused,
  TESTNET,
  cancelPayment,
  encodeAssertion,
  fromBase64,
  fromHex,
  invoke,
  policy as policyContract,
  prepareVaultCall,
  queuePayment,
  readQueue,
  renewVault,
  requestTestMoney,
  submit,
  transfer,
  vaultArguments,
  type DelegatedSigner,
  type ExternalSigner,
  type PackageRef,
  type QueuedPayment,
} from "@fusebell/core";
import { getNetwork, isConnected, requestAccess, signAuthEntry } from "@stellar/varial-sdk";
import { Address, Keypair, Operation, type xdr } from "@stellar/stellar-sdk/base";
import deployment from "../../../deployment.json";
import type { ApprovalWindow, NewPasskey } from "./approval.js";
import { Problem, type Message } from "./language.js";
import { recordState, server } from "./live.js";

/** A vault with the visitor's own keys. A throwaway key of this page pays all fees. */

const XLM = 10_000_000n;
const DEPOSIT = 2_000n * XLM;
const DAILY_LIMIT = 100n * XLM;
const QUEUE_DELAY = 86_400;
export const PAYMENT = 500n * XLM;
/** Bytes of an uncompressed P-256 key, at the end of its DER form. */
const POINT_LENGTH = 65;

export interface Vault {
  address: string;
  /** Recipient that one device may pay. */
  saved: string;
  first: DelegatedSigner;
  passkey: NewPasskey;
  payer: Keypair;
  watched: PackageRef;
  /** The ledger that created it. Nothing can wait since before. */
  since: number;
}

export async function connectVarial(): Promise<string> {
  if (!(await isConnected()).isConnected) {
    throw new Problem("Varial is not installed in this browser. Get it at varialwallet.com.");
  }
  const { address, error } = await requestAccess();
  if (error || !address) throw new Problem("Varial did not share an address.");
  const { networkPassphrase } = await getNetwork();
  if (networkPassphrase !== TESTNET.networkPassphrase) {
    throw new Problem("Switch Varial to Test Net, then connect again.");
  }
  return address;
}

const varial = (address: string): DelegatedSigner => ({
  kind: "delegated",
  address,
  sign: async (preimage) => {
    const { signedAuthEntry, error } = await signAuthEntry(preimage.toXdr("base64"), {
      networkPassphrase: TESTNET.networkPassphrase,
      address,
    });
    if (error || !signedAuthEntry) throw new Problem("Varial did not sign.");
    return { signature: fromBase64(signedAuthEntry), publicKey: address };
  },
});

/** The verifier contract reads the public key and then the passkey's ID. */
function passkeyBytes({ publicKey, credentialId }: NewPasskey): Uint8Array {
  return new Uint8Array([...publicKey.slice(-POINT_LENGTH), ...credentialId]);
}

const passkeySigner = (passkey: NewPasskey, approval?: ApprovalWindow): ExternalSigner => ({
  kind: "external",
  verifier: deployment.passkeyVerifier,
  key: passkeyBytes(passkey),
  sign: async (_digest, request) => {
    if (!approval) throw new Error("No approval window is open.");
    return encodeAssertion(await approval.sign(request, passkey.credentialId));
  },
});

export async function buildVault(
  owner: string,
  passkey: NewPasskey,
  watched: PackageRef,
): Promise<Vault> {
  const payer = Keypair.random();
  const saved = Keypair.random().publicKey();
  const accounts = [payer.publicKey(), saved];
  // Stellar accepts signatures only from accounts that exist. A new Varial key has none yet.
  if (!(await server.getAccount(owner).catch(() => null))) accounts.push(owner);
  await Promise.all(accounts.map((account) => requestTestMoney(server, account)));
  const send = async (operation: xdr.Operation) => {
    const receipt = await invoke(server, TESTNET.networkPassphrase, payer, operation);
    if (!receipt.succeeded) throw new Problem("Transaction {hash} failed.", { hash: receipt.hash });
    return receipt;
  };
  const first = varial(owner);
  const settings = {
    registry: deployment.registry,
    packages: [watched],
    token: deployment.token,
    recipients: [saved],
    dailyLimit: DAILY_LIMIT,
    queueDelay: QUEUE_DELAY,
  };
  const { returnValue, ledger } = await send(
    Operation.createCustomContract({
      address: Address.fromString(payer.publicKey()),
      wasmHash: fromHex(deployment.vaultWasm),
      constructorArgs: vaultArguments({
        signers: [first, passkeySigner(passkey)],
        policy: deployment.policy,
        settings,
      }),
      salt: crypto.getRandomValues(new Uint8Array(32)),
    }),
  );
  const address = returnValue as string;
  await send(transfer(deployment.token, { from: payer.publicKey(), to: address, amount: DEPOSIT }));
  return { address, saved, first, passkey, payer, watched, since: ledger };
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

/** Sends an order to the vault. With an approval window, both devices sign. */
async function order(
  { address, first, passkey, payer }: Vault,
  operation: xdr.Operation,
  approval?: ApprovalWindow,
): Promise<string> {
  try {
    const transaction = await prepareVaultCall(server, TESTNET.networkPassphrase, {
      vault: address,
      source: payer.publicKey(),
      operation,
      signers: approval ? [first, passkeySigner(passkey, approval)] : [first],
    });
    transaction.sign(payer);
    const receipt = await submit(server, transaction);
    if (!receipt.succeeded) throw new CallRefused(receipt.errors, receipt.hash);
    return receipt.hash;
  } catch (error) {
    if (!(error instanceof CallRefused)) throw error;
    const names = error.errors.map((code) => policyContract.Errors[code as 1]?.message as string);
    const reason = names.map((name) => REFUSALS[name]).find(Boolean);
    throw reason ? new Problem(reason) : error;
  }
}

type Payment = Pick<QueuedPayment, "to" | "amount">;

export const pay = (vault: Vault, to: string, approval?: ApprovalWindow): Promise<string> =>
  order(vault, transfer(deployment.token, { from: vault.address, to, amount: PAYMENT }), approval);

/** Announces a payment to someone new. One device is enough. */
export const queue = (vault: Vault, to: string): Promise<string> =>
  order(vault, queuePayment(vault.address, deployment.policy, { to, amount: PAYMENT }));

export const cancel = (vault: Vault, payment: Payment, approval: ApprovalWindow): Promise<string> =>
  order(vault, cancelPayment(vault.address, deployment.policy, payment), approval);

/** A renewal voids every payment announced before it. */
export async function cancelAll(vault: Vault, approval: ApprovalWindow): Promise<string> {
  const incidents = (await recordState(vault.watched))?.count ?? 0;
  return order(vault, renewVault(vault.address, deployment.policy, incidents), approval);
}

export interface Waiting {
  payments: QueuedPayment[];
  /** The policy refuses a renewal until the incident is closed. */
  incidentOpen: boolean;
}

export async function readWaiting({ address, since, watched }: Vault): Promise<Waiting> {
  const [payments, record] = await Promise.all([
    readQueue(server, deployment.policy, address, since),
    recordState(watched),
  ]);
  return { payments, incidentOpen: record?.open ?? false };
}

/** An account nobody paid before. */
export async function newRecipient(): Promise<string> {
  const recipient = Keypair.random().publicKey();
  await requestTestMoney(server, recipient);
  return recipient;
}

