import {
  CallRefused,
  TESTNET,
  encodeAssertion,
  fromBase64,
  invoke,
  policy as policyContract,
  prepareVaultCall,
  requestTestMoney,
  submit,
  transfer,
  vaultArguments,
  type DelegatedSigner,
  type ExternalSigner,
  type PackageRef,
} from "@fusebell/core";
import { getNetwork, isConnected, requestAccess, signAuthEntry } from "@stellar/freighter-api";
import { Address, Keypair, Operation, type xdr } from "@stellar/stellar-sdk/base";
import deployment from "../../../deployment.json";
import type { ApprovalWindow, NewPasskey } from "./approval.js";
import { server } from "./live.js";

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
}

export async function connectFreighter(): Promise<string> {
  if (!(await isConnected()).isConnected) {
    throw new Error("Freighter is not installed in this browser. Get it at freighter.app.");
  }
  const { address, error } = await requestAccess();
  if (error || !address) throw new Error("Freighter did not share an address.");
  const { networkPassphrase } = await getNetwork();
  if (networkPassphrase !== TESTNET.networkPassphrase) {
    throw new Error("Switch Freighter to Test Net, then connect again.");
  }
  return address;
}

const freighter = (address: string): DelegatedSigner => ({
  kind: "delegated",
  address,
  sign: async (preimage) => {
    const { signedAuthEntry, error } = await signAuthEntry(preimage.toXdr("base64"), {
      networkPassphrase: TESTNET.networkPassphrase,
      address,
    });
    if (error || !signedAuthEntry) throw new Error("Freighter did not sign.");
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
  // Stellar accepts signatures only from accounts that exist. A new Freighter key has none yet.
  if (!(await server.getAccount(owner).catch(() => null))) accounts.push(owner);
  await Promise.all(accounts.map((account) => requestTestMoney(server, account)));
  const send = async (operation: xdr.Operation) => {
    const receipt = await invoke(server, TESTNET.networkPassphrase, payer, operation);
    if (!receipt.succeeded) throw new Error(`Transaction ${receipt.hash} failed.`);
    return receipt;
  };
  const first = freighter(owner);
  const settings = {
    registry: deployment.registry,
    packages: [watched],
    token: deployment.token,
    recipients: [saved],
    dailyLimit: DAILY_LIMIT,
    queueDelay: QUEUE_DELAY,
  };
  const { returnValue } = await send(
    Operation.createCustomContract({
      address: Address.fromString(payer.publicKey()),
      wasmHash: Uint8Array.from(deployment.vaultWasm.match(/../g)!, (byte) => parseInt(byte, 16)),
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
  return { address, saved, first, passkey, payer };
}

/** Pays from the vault and returns the transaction. With an approval window, both devices sign. */
export async function pay(vault: Vault, to: string, approval?: ApprovalWindow): Promise<string> {
  const { address, first, passkey, payer } = vault;
  const operation = transfer(deployment.token, { from: address, to, amount: PAYMENT });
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
    if (names.includes("NotQueued")) {
      throw new Error("The vault refuses: 500 is above the daily limit of 100 for one device.");
    }
    if (names.includes("Caution") || names.includes("Incident")) {
      throw new Error("The vault refuses: a package it watches has an incident.");
    }
    throw error;
  }
}

/** An account nobody paid before. */
export async function newRecipient(): Promise<string> {
  const recipient = Keypair.random().publicKey();
  await requestTestMoney(server, recipient);
  return recipient;
}

