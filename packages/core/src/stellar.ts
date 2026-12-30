import {
  Address,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  scValToNative,
  type Keypair,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk/base";
import type { AssembledTransaction } from "@stellar/stellar-sdk/contract";
import { Api, Server, assembleTransaction } from "@stellar/stellar-sdk/rpc";
import { MAIN_RULE, buildVaultAuth, type VaultSigner } from "./vault.js";

/** Sends transactions and explains refusals. Works in Node and in browsers. */

export interface Network {
  rpcUrl: string;
  networkPassphrase: string;
}

export const TESTNET: Network = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
};

/** Highest inclusion fee offered, in stroops. The network charges the going rate. */
const MAX_FEE = "1000000";
const VALID_SECONDS = 120;
/** Options for calls made with a generated contract client. */
export const CALL_OPTIONS = { fee: MAX_FEE, timeoutInSeconds: VALID_SECONDS };
/** Ledgers a vault signature stays valid: about five minutes. */
export const SIGNATURE_LEDGERS = 60;
const POLL_MS = 1_000;
/** After three ledgers without a transaction, its place may have gone to another one. */
const LOST_PLACE_MS = 15_000;
/** Ledgers close every five seconds. */
const LEDGER_PATIENCE_MS = 60_000;
/** A machine that stays behind for longer is broken, and its answer is taken as it is. */
const STALE_PATIENCE_MS = 30_000;
const STALE_RETRY_MS = 500;
/** Waits between questions to a server that says it is busy: about 20 seconds in all. */
const BUSY_RETRY_MS = [500, 1_000, 2_000, 3_000, 4_000, 5_000, 5_000];

export interface Receipt {
  hash: string;
  succeeded: boolean;
  ledger: number;
  closedAt: Date;
  /** Charged fee in stroops. */
  fee: bigint;
  returnValue: unknown;
  /** Contract error codes behind a failure, innermost first. */
  errors: number[];
  /** Address of the contract that refused, or null. `explainRefusal` puts both into words. */
  refusedBy: string | null;
}

/** The network's simulation refused a call, so nothing was sent. */
export class CallRefused extends Error {
  constructor(
    readonly errors: number[],
    readonly detail: string,
    /** Address of the contract that refused. The same number means something else in another. */
    readonly contract: string | null = null,
  ) {
    super(errors.length ? `Refused with contract error ${errors.join(", ")}` : firstLine(detail));
    this.name = "CallRefused";
  }
}

const firstLine = (text: string) => text.split("\n", 1)[0]!;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Collects contract error codes. A smart account hides its policy's error behind `Auth`, so the
 * codes come from the diagnostic events.
 */
export function contractErrors(events: xdr.DiagnosticEvent[], message = ""): number[] {
  const codes = new Set<number>();
  for (const { event } of events) {
    for (const value of [...event.body.v0.topics, event.body.v0.data]) collectErrors(value, codes);
  }
  for (const [, code] of message.matchAll(/Error\(Contract, #(\d+)\)/g)) codes.add(Number(code));
  return [...codes];
}

/** The contract whose error made a call fail. Those above it only repeat the code. */
export function refusingContract(events: xdr.DiagnosticEvent[]): string | null {
  const first = events.find(({ event }) => {
    const [topic] = event.body.v0.topics;
    return topic?.type === "scvSymbol" && String(topic.sym) === "error";
  });
  const id = first?.event.contractId;
  return id ? Address.contract(id.toBytes()).toString() : null;
}

function collectErrors(value: xdr.ScVal, codes: Set<number>): void {
  if (value.type === "scvError" && value.error.type === "sceContract") {
    codes.add(value.error.contractCode);
  } else if (value.type === "scvVec") {
    for (const item of value.vec ?? []) collectErrors(item, codes);
  }
}

/** Who refused in a failed simulation, and with which numbers. */
export const refusalOf = ({ events, error }: Api.SimulateTransactionErrorResponse) =>
  new CallRefused(contractErrors(events, error), error, refusingContract(events));

function assertSimulated(
  simulation: Api.SimulateTransactionResponse,
): asserts simulation is Api.SimulateTransactionSuccessResponse {
  if (Api.isSimulationError(simulation)) {
    throw refusalOf(simulation);
  }
}

/** The ledger of our latest transaction on each server, and until when to insist on it. */
const floors = new WeakMap<Server, { ledger: number; until: number }>();

/** Makes `server` ask again when an answer is older than `ledger`. */
export function neverOlderThan(server: Server, ledger: number): void {
  if (ledger < (floors.get(server)?.ledger ?? 0)) return;
  floors.set(server, { ledger, until: Date.now() + STALE_PATIENCE_MS });
}

/** The server took no look at the question: "preflight queue full; retry later". */
const BUSY = /queue full/i;

/**
 * Connects to the RPC. Several machines share its address and one may be a ledger behind. Right
 * after a transaction, such an answer would show an old balance or sequence number. Every answer
 * names its ledger, so an old one is recognised and the question asked again. A full queue is no
 * answer at all, so that question is asked again too.
 *
 * Contract clients need this server as their `server` option.
 */
export function createServer({ rpcUrl }: { rpcUrl: string }, options?: Server.Options): Server {
  const server = new Server(rpcUrl, options);
  const { httpClient } = server;
  /** How often each question met a full queue. */
  const refusals = new WeakMap<object, number>();
  httpClient.interceptors.response.use(async (response) => {
    const { latestLedger, sequence, status, error } = response.data?.result ?? {};
    const question = response.config.data;
    if (BUSY.test(String(error ?? response.data?.error?.message))) {
      const times = refusals.get(question) ?? 0;
      const pause = BUSY_RETRY_MS[times];
      if (pause === undefined) return response;
      refusals.set(question, times + 1);
      await sleep(pause);
      return httpClient.post(rpcUrl, question);
    }
    // An accepted transaction must not be sent twice. A refusal by a late machine may be wrong.
    const isSending = JSON.stringify(question).includes("sendTransaction");
    if (isSending && status !== "ERROR") return response;
    const ledger = Number(latestLedger ?? sequence ?? Infinity);
    const floor = floors.get(server);
    if (!floor || ledger >= floor.ledger || Date.now() > floor.until) return response;
    await sleep(STALE_RETRY_MS);
    return httpClient.post(rpcUrl, question);
  });
  return server;
}

/** Sends a signed transaction and waits until a ledger includes it, successful or not. */
export async function submit(server: Server, transaction: Transaction): Promise<Receipt> {
  let sent = await server.sendTransaction(transaction);
  for (let tries = 0; sent.status === "TRY_AGAIN_LATER" && tries < 10; tries++) {
    await sleep(POLL_MS);
    sent = await server.sendTransaction(transaction);
  }
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new Error(`The network rejected the transaction: ${sent.errorResult?.result.type ?? "busy"}`);
  }
  let lostPlace = false;
  for (const start = Date.now(); Date.now() - start < VALID_SECONDS * 1_000; await sleep(POLL_MS)) {
    // A failed poll says nothing about the transaction, so it does not end the wait.
    const found = await server.getTransaction(sent.hash).catch(() => null);
    if (!found) continue;
    if (found.status === Api.GetTransactionStatus.NOT_FOUND) {
      // Asked once more after the place was seen taken: it may have been this very transaction.
      if (lostPlace) throw new Error(`Another transaction took the place of ${sent.hash}`);
      if (Date.now() - start > LOST_PLACE_MS) lostPlace = await isPlaceTaken(server, transaction);
      continue;
    }
    neverOlderThan(server, found.ledger);
    const succeeded = found.status === Api.GetTransactionStatus.SUCCESS;
    return {
      hash: sent.hash,
      succeeded,
      ledger: found.ledger,
      closedAt: new Date(Number(found.createdAt) * 1_000),
      fee: BigInt(found.resultXdr.feeCharged),
      returnValue: succeeded && found.returnValue ? scValToNative(found.returnValue) : undefined,
      errors: contractErrors(found.diagnosticEventsXdr ?? []),
      refusedBy: succeeded ? null : refusingContract(found.diagnosticEventsXdr ?? []),
    };
  }
  throw new Error(`No ledger included transaction ${sent.hash} in time`);
}

/** Whether a ledger holds a transaction of the same account with this sequence number or a later one. */
async function isPlaceTaken(server: Server, { source, sequence }: Transaction): Promise<boolean> {
  const account = await server.getAccount(source).catch(() => null);
  return account !== null && BigInt(account.sequenceNumber()) >= BigInt(sequence);
}

/** Contract operations need a simulation for their resources, classic ones do not support it. */
const SIMULATED = new Set(["invokeHostFunction", "extendFootprintTtl", "restoreFootprint"]);

/** Signs and sends one operation. */
export async function invoke(
  server: Server,
  networkPassphrase: string,
  source: Keypair,
  operation: xdr.Operation,
): Promise<Receipt> {
  const transaction = await buildTransaction(server, networkPassphrase, source.publicKey(), operation);
  let ready = transaction;
  if (SIMULATED.has(operation.body.type)) {
    const simulation = await server.simulateTransaction(transaction);
    assertSimulated(simulation);
    ready = assembleTransaction(transaction, simulation).build();
  }
  ready.sign(source);
  return submit(server, ready);
}

/** Pays for a written byte several times over. The network returns what it does not charge. */
const WRITTEN_BYTE_FEE = 5n;

/**
 * Leaves room for entries that the simulation reports as deleted. When a contract survives a
 * failed payment, the payer's balance is among them, although it stays and the network counts it.
 */
export function leaveWriteRoom(
  transaction: Transaction,
  changes: readonly Api.LedgerEntryChange[] = [],
): Transaction {
  const envelope = transaction.toEnvelope();
  const ext = envelope.type === "envelopeTypeTx" ? envelope.v1.tx.ext : undefined;
  const deleted = changes.filter(({ before, after }) => before && !after);
  const bytes = deleted.reduce((sum, { before }) => sum + before!.toXDR().length, 0);
  if (!ext || !("sorobanData" in ext) || bytes === 0) return transaction;
  const { resources, resourceFee } = ext.sorobanData;
  const sorobanData = new SorobanDataBuilder(ext.sorobanData)
    .setResources(resources.instructions, resources.diskReadBytes, resources.writeBytes + bytes)
    .setResourceFee(resourceFee + BigInt(bytes) * WRITTEN_BYTE_FEE)
    .build();
  const inclusionFee = BigInt(transaction.fee) - resourceFee;
  return TransactionBuilder.cloneFrom(transaction, {
    fee: inclusionFee.toString(),
    networkPassphrase: transaction.networkPassphrase,
    sorobanData,
  }).build();
}

/** Signs and sends a call made with a generated contract client. */
export async function sendCall<T>(
  server: Server,
  call: AssembledTransaction<T>,
  source: Keypair,
): Promise<Receipt> {
  assertSimulated(call.simulation!);
  const { stateChanges } = call.simulation as Api.SimulateTransactionSuccessResponse;
  const transaction = leaveWriteRoom(call.built!, stateChanges);
  transaction.sign(source);
  return submit(server, transaction);
}

export async function buildTransaction(
  server: Server,
  networkPassphrase: string,
  source: string,
  operation: xdr.Operation,
): Promise<Transaction> {
  return new TransactionBuilder(await server.getAccount(source), {
    fee: MAX_FEE,
    networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(VALID_SECONDS)
    .build();
}

/**
 * Prepares a call that a vault has to authorize, up to the signature of `source`, which only pays
 * the fee. Throws `CallRefused` if the vault's rules do not allow it right now.
 */
export async function prepareVaultCall(
  server: Server,
  networkPassphrase: string,
  call: {
    vault: string;
    source: string;
    operation: xdr.Operation;
    signers: VaultSigner[];
    /** `MAIN_RULE` if left out. */
    rule?: number;
  },
): Promise<Transaction> {
  const { vault, source, operation, signers, rule = MAIN_RULE } = call;
  const draft = await buildTransaction(server, networkPassphrase, source, operation);
  const simulation = await server.simulateTransaction(draft);
  assertSimulated(simulation);
  const entry = simulation.result?.auth[0];
  if (!entry) throw new Error("The call does not need the vault's authorization");

  const auth = await buildVaultAuth(entry, {
    vault,
    signers,
    rule,
    validUntilLedger: simulation.latestLedger + SIGNATURE_LEDGERS,
    networkPassphrase,
  });
  const body = operation.body;
  if (body.type !== "invokeHostFunction") throw new Error("Expected a contract call");
  const signed = await buildTransaction(
    server,
    networkPassphrase,
    source,
    Operation.invokeHostFunction({ func: body.invokeHostFunctionOp.hostFunction, auth }),
  );
  // The first simulation skipped the signatures. This one runs the vault's rules.
  const checked = await server.simulateTransaction(signed);
  assertSimulated(checked);
  return assembleTransaction(signed, checked).build();
}

/** Asks friendbot for free test money. It is shared, so a refusal is tried again. */
export async function requestTestMoney(server: Server, address: string): Promise<void> {
  let reason = "";
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
      if (response.ok) {
        // The RPC may see the account a ledger later than friendbot.
        for (let i = 0; i < 20; i++) {
          if (await server.getAccount(address).catch(() => null)) return;
          await sleep(POLL_MS);
        }
      }
      reason = `status ${response.status}`;
    } catch (error) {
      reason = (error as Error).message;
    }
    await sleep(attempt * 2_000);
  }
  throw new Error(`Friendbot gave no test money (${reason}). Please try again in a minute`);
}

/** Waits for a ledger after `ledger`. */
export async function nextLedger(server: Server, ledger: number): Promise<void> {
  for (const start = Date.now(); Date.now() - start < LEDGER_PATIENCE_MS; await sleep(POLL_MS)) {
    if ((await server.getLatestLedger()).sequence > ledger) return;
  }
  throw new Error(`No ledger followed ${ledger} in time`);
}
