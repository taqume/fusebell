import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import {
  getBuild,
  getPackage,
  refusingContract,
  registry,
  submit,
  toHex,
  utf8,
  versionDigest,
} from "#core";
import {
  Address,
  Asset,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  scValToNative,
} from "#stellar";
import { PROJECT_FILE, loadKey, network, readProject, server } from "./project.js";
import { formatAmount, print, transactionLink } from "./text.js";

/** Transactions of the team's account, which needs two of three signatures. */

/** One XLM, left for network fees when a bounty is paid in. */
const FEE_MARGIN = 10_000_000n;
/** Time the second member has to sign. */
const DAY = 86_400;
/** Ten XLM. Registering a package with 1,557 releases took 2.1. */
const MAX_FEE = 100_000_000n;
/** Half an XLM, which the network keeps locked for every entry of an account. */
const RESERVE = 5_000_000n;
/** The token of every bounty, and what it answers if a balance is too low. */
const XLM = Asset.native().contractId(network.networkPassphrase);
const BALANCE_ERROR = "10";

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

/** What an account can pay, in stroops: its balance without the reserve and open offers. */
export function spendable({ balance, numSubEntries, ext }) {
  const { liabilities, ext: more } = ext.type === "v1" ? ext.v1 : {};
  const { numSponsoring = 0, numSponsored = 0 } = more?.type === "v2" ? more.v2 : {};
  const entries = BigInt(2 + numSubEntries + numSponsoring - numSponsored);
  const free = balance - entries * RESERVE - (liabilities?.selling ?? 0n);
  return free > 0n ? free : 0n;
}

/** What the team's account lacks for paying `amount` and the network fee, in stroops. */
export async function missingFunds(team, amount) {
  const missing = amount + FEE_MARGIN - spendable(await server.getAccountEntry(team));
  return missing > 0n ? missing : 0n;
}

/** How a member sends XLM to the team's account. */
export const depositCommand = (team, units) =>
  "  stellar tx new payment --network testnet --source <your identity> \\\n" +
  `    --destination ${team} --amount ${units}`;

/** Prepares a registry call from the team's account and adds the caller's signature. */
export async function propose(project, method, args) {
  const client = new registry.Client({
    contractId: project.registry,
    ...network,
    server,
    publicKey: project.team,
    errorTypes: registry.Errors,
  });
  const call = await client[method](args, { timeoutInSeconds: DAY, fee: "1000000" });
  if (call.simulation.error) throw new Error(explain(call.simulation, project.registry));
  await signAndForward(call.built, `${method}.fusebell-tx`);
}

/** The second member's step: shows what the file does, signs it and sends it. */
export async function signFile(path, { yes } = {}) {
  const transaction = TransactionBuilder.fromXDR(
    readFileSync(path, "utf8").trim(),
    network.networkPassphrase,
  );
  const project = readProject();
  const { method, args, lines } = describe(transaction, project);
  assertCurrent(transaction, method, await server.getAccountEntry(transaction.source));
  print("This transaction", ...lines, "");
  await verify(project, method, args, { yes });
  if (!yes) await confirm("Sign it?", "Not signed. Add --yes to sign without a question");
  await signAndForward(transaction, path);
}

/** A file that no ledger would take any more. The network's own answer to it says little. */
export function assertCurrent({ timeBounds, sequence }, method, { seqNum }, now = Date.now()) {
  const command = { claim: "init", watch: "init", add_key: "add-key" }[method] ?? method;
  const again = `Prepare it again: fusebell ${command}`;
  if (timeBounds && Number(timeBounds.maxTime) * 1_000 <= now) {
    throw new Error(`This file is more than a day old. ${again}`);
  }
  if (BigInt(sequence) !== BigInt(seqNum) + 1n) {
    throw new Error(`The team's account has made another transaction since. ${again}`);
  }
}

/** Some steps need a person at the keyboard, or the explicit `--yes` of a script. */
export async function confirm(question, withoutTerminal) {
  if (!process.stdin.isTTY) throw new Error(withoutTerminal);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(`${question} (y/N) `).finally(() => terminal.close());
  if (!/^y(es)?$/i.test(answer.trim())) throw new Error("Stopped. Nothing was signed");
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
  watch: ["package", "owner", "repository", null, "fee", "challenge window"],
  approve: ["package", "owner", "version", "integrity"],
  fund: ["package", "owner", "amount"],
  leave: ["package", "owner"],
  withdraw: ["package", "owner"],
  clear: ["package", "owner"],
  guards: ["package", "owner", "guards"],
  add_key: ["package", "owner", "npm key"],
  revoke: ["package", "owner", "version"],
  retire: ["package", "owner"],
};

const inXlm = (units) => `${formatAmount(units)} XLM`;
/** Arguments that need a unit. */
const SHOWN = {
  fee: inXlm,
  amount: inXlm,
  "challenge window": (seconds) => `${seconds} seconds`,
  "npm key": toHex,
};

export function describe(transaction, project = readProject()) {
  // A fee bump has no operations of its own.
  const [operation, ...others] = transaction.operations ?? [];
  const call =
    operation?.type === "invokeHostFunction" &&
    operation.func.type === "hostFunctionTypeInvokeContract" &&
    operation.func.invokeContract;
  const method = String(call && call.functionName);
  const labels = Object.hasOwn(CALLS, method) ? CALLS[method] : [];
  if (!labels.length || others.length || call.args.length !== labels.length) throw new Error("This file is not a Fusebell team transaction");
  const contract = Address.fromScAddress(call.contractAddress).toString();
  const { registry: expected, team } = project;
  const sources = [transaction.source, operation.source ?? team];
  if (contract !== expected || sources.some((source) => source !== team)) {
    throw new Error(`This file is about another registry or team than ${PROJECT_FILE}`);
  }
  const fee = BigInt(transaction.fee);
  if (fee > MAX_FEE) throw new Error(`This file offers a network fee of ${formatAmount(fee)} XLM`);
  const values = call.args.map((arg) => scValToNative(arg));
  const lines = [
    `  calls             ${method} on ${contract}`,
    ...labels.flatMap((label, i) => {
      if (!label) return [];
      const text = SHOWN[label]?.(values[i]) ?? decode(values[i]);
      return `  ${label.padEnd(17)} ${text}`;
    }),
    `  network fee       up to ${formatAmount(fee)} XLM`,
  ];
  return { method, args: values, lines };
}

/** Checks what a member cannot see in the text, before they sign. */
async function verify(project, method, args, options) {
  const name = decode(args[0]);
  if (["add_key", "revoke", "retire", "clear"].includes(method)) {
    const checks = await import("./checks.js");
    const lines = {
      add_key: () => checks.checkKey(args[2]),
      revoke: () => checks.checkRevocation(project, name, decode(args[2])),
      retire: () => checks.checkRetirement(project, name),
      clear: () => checks.checkClear(project, name),
    };
    print(...(await lines[method]()), "");
  }
  if (method === "approve") {
    const { review } = await import("./release.js");
    const found = await review(decode(args[3]), options);
    if (found.name !== name || found.version !== decode(args[2])) {
      throw new Error(`This folder holds ${found.name}@${found.version}, another release than the file`);
    }
  }
  if (method === "claim" || method === "watch") {
    const baseline = args[method === "claim" ? 4 : 3];
    const { allVersions, releases } = await getPackage(name, { fresh: true });
    const unknown = unpublishedInBaseline(baseline, allVersions);
    if (unknown) {
      throw new Error(`${unknown} version(s) in the list of old releases are not on npm. Not signed`);
    }
    const missing = missingInBaseline(baseline, allVersions);
    print(
      missing.length
        ? `! npm lists releases that count as new, and anyone may report them: ${missing.join(", ")}`
        : "The list of old releases holds every version on npm",
      ...(method === "watch" ? [await confirmRepository(releases, decode(args[2]))] : []),
      "",
    );
  }
}

/** Compares the repository in the file with the one that built the newest release on record. */
export async function confirmRepository(releases, expected) {
  const { id, build } = await getLatestBuild(releases);
  if (build.repository !== expected) {
    throw new Error(`${id} was built by repository ${build.repository}, not by ${expected}. Not signed`);
  }
  return `${id} was built by this repository: ${build.repositoryUrl}`;
}

/** The newest release with a build record. Every member asks npm on their own computer. */
export async function getLatestBuild(releases) {
  const recorded = releases.findLast((release) => release.hasPublishRecord);
  if (!recorded) throw new Error("No release of this package has a build record");
  const { name, version } = recorded;
  const build = await getBuild(name, version);
  if (!build?.repository) throw new Error(`${name}@${version} was not built by GitHub Actions`);
  return { id: `${name}@${version}`, build };
}

/**
 * Counts entries that match no version npm shows. Such an entry would let a later release with
 * that number pass as old, without any alarm.
 */
export function unpublishedInBaseline(baseline, versions) {
  const known = new Set(versions.map((version) => toHex(versionDigest(version))));
  return digestsIn(baseline).filter((digest) => !known.has(digest)).length;
}

/** Versions npm shows that the list leaves out. */
export function missingInBaseline(baseline, versions) {
  const listed = new Set(digestsIn(baseline));
  return versions.filter((version) => !listed.has(toHex(versionDigest(version))));
}

const digestsIn = (baseline) => toHex(baseline).match(/.{32}/g) ?? [];

/** Turns a failed simulation into one readable line. Contracts reuse each other's numbers. */
export function explain({ error, events }, registryAddress) {
  const code = /Error\(Contract, #(\d+)\)/.exec(error)?.[1];
  const contract = refusingContract(events);
  if (!code || !contract) return error.split("\n", 1)[0];
  if (contract === XLM && code === BALANCE_ERROR) return "The account has too little XLM for this";
  const name = contract === registryAddress && registry.Errors[code]?.message;
  return name ? `The registry refused: ${name}` : `${contract} refused with error ${code}`;
}

export const packageArguments = ({ team }, { name }) => ({ name: utf8(name), owner: team });
