import { readFileSync, writeFileSync } from "node:fs";
import { getPackage, registry, submit, toHex, utf8, versionDigest } from "@fusebell/core";
import {
  Address,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  scValToNative,
} from "@stellar/stellar-sdk/base";
import { PROJECT_FILE, loadKey, network, readProject, server } from "./project.js";
import { formatAmount, print, transactionLink } from "./text.js";

/** Transactions of the team's account, which needs two of three signatures. */

/** Time the second member has to sign. */
const DAY = 86_400;

/** Creates an account that only its members control: two of three signatures, no master key. */
export async function createTeam(payer, members) {
  const team = Keypair.random();
  const source = await server.getAccount(payer.publicKey());
  const builder = new TransactionBuilder(source, {
    fee: "100000",
    networkPassphrase: network.networkPassphrase,
  }).addOperation(
    Operation.createAccount({ destination: team.publicKey(), startingBalance: "50" }),
  );
  for (const member of members) {
    builder.addOperation(
      Operation.setOptions({
        source: team.publicKey(),
        signer: { ed25519PublicKey: member, weight: 1 },
      }),
    );
  }
  const thresholds = { lowThreshold: 2, medThreshold: 2, highThreshold: 2 };
  builder.addOperation(
    Operation.setOptions({ source: team.publicKey(), masterWeight: 0, ...thresholds }),
  );
  const transaction = builder.setTimeout(120).build();
  // The team's own key signs once, here, and is then useless and forgotten.
  transaction.sign(payer, team);
  await complete(transaction);
  return team.publicKey();
}

export async function readSigners(account) {
  const entry = await server.getAccountEntry(account);
  const [masterWeight, , medium] = entry.thresholds.toBytes();
  const signers = entry.signers
    .filter(({ key }) => key.type === "signerKeyTypeEd25519")
    .map(({ key, weight }) => ({
      address: StrKey.encodeEd25519PublicKey(key.ed25519.toBytes?.() ?? key.ed25519),
      weight,
    }));
  if (masterWeight > 0) signers.push({ address: account, weight: masterWeight });
  return { signers, needed: Math.max(medium, 1) };
}

/** Prepares a registry call from the team's account and adds the caller's signature. */
export async function propose(project, method, args) {
  const client = new registry.Client({
    contractId: project.registry,
    ...network,
    publicKey: project.team,
    errorTypes: registry.Errors,
  });
  const call = await client[method](args, { timeoutInSeconds: DAY, fee: "1000000" });
  if (call.simulation.error) throw new Error(explain(call.simulation.error));
  await signAndForward(call.built, `${method}.fusebell-tx`);
}

/** The second member's step: shows what the file does, signs it and sends it. */
export async function signFile(path) {
  if (!path) throw new Error("Name the transaction file: fusebell sign <file>");
  const transaction = TransactionBuilder.fromXDR(
    readFileSync(path, "utf8").trim(),
    network.networkPassphrase,
  );
  const { method, args, lines } = describe(transaction);
  print("This transaction", ...lines, "");
  await verify(method, args);
  await signAndForward(transaction, path);
}

/** Sends the transaction once enough members signed. Until then it goes to a file. */
async function signAndForward(transaction, path) {
  const key = loadKey();
  const { signers, needed } = await readSigners(transaction.source);
  if (!signers.some(({ address }) => address === key.publicKey())) {
    throw new Error(`${key.publicKey()} is not a signer of ${transaction.source}`);
  }
  if (!signedBy(transaction, key.publicKey())) transaction.sign(key);
  const weight = signers
    .filter(({ address }) => signedBy(transaction, address))
    .reduce((sum, signer) => sum + signer.weight, 0);

  if (weight >= needed) return complete(transaction);
  writeFileSync(path, `${transaction.toXDR()}\n`);
  print(
    `Signed: ${weight} of ${needed}. Another member has to run this within a day:`,
    `  fusebell sign ${path}`,
  );
}

function signedBy(transaction, address) {
  const key = Keypair.fromPublicKey(address);
  return transaction.signatures.some(({ signature }) =>
    key.verify(transaction.hash(), signature.toBytes()),
  );
}

async function complete(transaction) {
  const receipt = await submit(server, transaction);
  const link = transactionLink(receipt.hash);
  if (!receipt.succeeded) throw new Error(`The transaction failed: ${link}`);
  print(`Done: ${link}`);
  return receipt;
}

const decode = (value) =>
  value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value);

/** What each argument of a team call is. Anything else is refused, not shown half understood. */
const CALLS = {
  claim: ["package", "version", "integrity", null, null, "fee"],
  watch: ["package", "owner", null, "fee", "challenge window"],
  approve: ["package", "owner", "version", "integrity"],
  fund: ["package", "owner", "amount"],
  leave: ["package", "owner"],
  withdraw: ["package", "owner"],
  clear: ["package", "owner"],
  guards: ["package", "owner", "guards"],
};

function describe(transaction) {
  const [operation, ...others] = transaction.operations;
  const call =
    operation?.type === "invokeHostFunction" &&
    operation.func.type === "hostFunctionTypeInvokeContract" &&
    operation.func.invokeContract;
  const labels = call && CALLS[String(call.functionName)];
  if (!labels || others.length) throw new Error("This file is not a Fusebell team transaction");
  const contract = Address.fromScAddress(call.contractAddress).toString();
  const { registry: expected, team } = readProject();
  if (contract !== expected || transaction.source !== team) {
    throw new Error(`This file is about another registry or team than ${PROJECT_FILE}`);
  }
  const values = call.args.map((arg) => scValToNative(arg));
  const lines = [
    `  calls             ${call.functionName} on ${contract}`,
    ...labels.flatMap((label, i) => {
      if (!label) return [];
      const money = label === "fee" || label === "amount";
      return `  ${label.padEnd(17)} ${money ? formatAmount(values[i]) : decode(values[i])}`;
    }),
  ];
  return { method: String(call.functionName), args: values, lines };
}

/** Checks what a member cannot see in the text, before they sign. */
async function verify(method, args) {
  if (method === "approve") {
    const { review } = await import("./release.js");
    const { name, version } = await review(decode(args[3]));
    if (name !== decode(args[0]) || version !== decode(args[2])) {
      throw new Error(`This folder holds ${name}@${version}, another release than the file`);
    }
  }
  if (method === "claim" || method === "watch") {
    const baseline = args[method === "claim" ? 4 : 2];
    const { allVersions } = await getPackage(decode(args[0]), { fresh: true });
    const unknown = unpublishedInBaseline(baseline, allVersions);
    if (unknown) {
      throw new Error(`${unknown} version(s) in the list of old releases are not on npm. Not signed`);
    }
  }
}

/**
 * Counts entries that match no version npm shows. Such an entry would let a later release with
 * that number pass as old, without any alarm.
 */
export function unpublishedInBaseline(baseline, versions) {
  const known = new Set(versions.map((version) => toHex(versionDigest(version))));
  return toHex(baseline)
    .match(/.{32}/g)
    .filter((digest) => !known.has(digest)).length;
}

/** Turns a simulation error into one readable line. */
export function explain(error) {
  const code = /Error\(Contract, #(\d+)\)/.exec(error)?.[1];
  const name = code && registry.Errors[code]?.message;
  return name ? `The registry refused: ${name}` : error.split("\n", 1)[0];
}

export const packageArguments = ({ team }, { name }) => ({ name: utf8(name), owner: team });
