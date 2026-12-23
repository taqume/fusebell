// Accounts and contracts on Stellar testnet, shared by judge.mjs and deploy.mjs.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { TESTNET, invoke, toHex } from "@fusebell/core";
import { Address, Asset, Keypair, Operation, hash } from "@stellar/stellar-sdk/base";
import { Server } from "@stellar/stellar-sdk/rpc";

export const server = new Server(TESTNET.rpcUrl);
export const XLM = Asset.native().contractId(TESTNET.networkPassphrase);
export const xlm = (amount) => BigInt(amount) * 10_000_000n;

export const explorer = {
  transaction: (id) => `https://stellar.expert/explorer/testnet/tx/${id}`,
  contract: (id) => `https://stellar.expert/explorer/testnet/contract/${id}`,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Creates accounts with free test money. Friendbot is shared, so a refusal is tried again. */
export function createAccounts(count) {
  return Promise.all(
    Array.from({ length: count }, async () => {
      const account = Keypair.random();
      await fund(account.publicKey());
      return account;
    }),
  );
}

export async function fund(address) {
  let reason;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
      if (response.ok) {
        // The RPC may see the account a ledger later than friendbot.
        for (let i = 0; i < 20; i++) {
          if (await server.getAccount(address).catch(() => null)) return;
          await sleep(1_000);
        }
      }
      reason = `status ${response.status}`;
    } catch (error) {
      reason = error.message;
    }
    await sleep(attempt * 2_000);
  }
  throw new Error(`Friendbot gave no test money (${reason}). Please try again in a minute`);
}

export async function send(source, operation) {
  const receipt = await invoke(server, TESTNET.networkPassphrase, source, operation);
  if (!receipt.succeeded) throw new Error(`Transaction failed: ${explorer.transaction(receipt.hash)}`);
  return receipt;
}

/** Uploads a committed build and returns its hash, which must match `SHA256SUMS`. */
export async function upload(source, name) {
  const folder = new URL("../../contracts/wasm/", import.meta.url);
  const file = `fusebell_${name}.wasm`;
  const wasm = readFileSync(new URL(file, folder));
  const expected = readFileSync(new URL("SHA256SUMS", folder), "utf8")
    .split("\n")
    .find((line) => line.endsWith(`  ${file}`))
    ?.slice(0, 64);
  if (toHex(hash(wasm)) !== expected) throw new Error(`${file} does not match SHA256SUMS`);
  const receipt = await send(source, Operation.uploadContractWasm({ wasm }));
  if (toHex(receipt.returnValue) !== expected) throw new Error(`${file} changed on the way`);
  return { wasmHash: receipt.returnValue, hash: receipt.hash };
}

/** Creates a contract and returns its address. */
export async function create(source, wasmHash, constructorArgs) {
  const receipt = await send(
    source,
    Operation.createCustomContract({
      address: Address.fromString(source.publicKey()),
      wasmHash,
      constructorArgs,
      salt: randomBytes(32),
    }),
  );
  return { address: receipt.returnValue, hash: receipt.hash };
}
