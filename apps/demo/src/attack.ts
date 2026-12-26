import {
  CALL_OPTIONS,
  CallRefused,
  buildBaseline,
  createServer,
  fromHex,
  invoke,
  nextLedger,
  policy as policyContract,
  prepareVaultCall,
  registry as registryContract,
  requestTestMoney,
  sealHash,
  sendCall,
  submit,
  transfer,
  utf8,
  vaultArguments,
  type Network,
  type Receipt,
  type VaultSigner,
} from "@fusebell/core";
import { Address, Keypair, Operation, type Transaction, type xdr } from "@stellar/stellar-sdk/base";
import type { AssembledTransaction } from "@stellar/stellar-sdk/contract";

/**
 * One theft on two accounts of the same user. The site runs it with fresh accounts, and
 * scripts/evidence.mjs runs it once on the main registry with the real waiting times.
 */

export type Step = "ready" | "claimed" | "stolen" | "refused" | "rent" | "settled";

export interface AttackEvent {
  step: Step;
  /** The step's transaction. */
  hash: string;
  /** When its ledger closed. */
  at: string;
}

export interface AttackResult {
  plain: string;
  vault: string;
  thief: string;
  /** The recipient that the vault's owner saved. */
  landlord: string;
  owner: string;
  events: AttackEvent[];
  /** Pays from the vault with the key that was stolen in this run. Nobody else ever has that key. */
  steal: (to: string, amount: bigint) => Promise<Receipt>;
}

export interface Deployment {
  token: string;
  policy: string;
  deviceVerifier: string;
  vaultWasm: string;
}

export interface SignedRelease {
  name: string;
  version: string;
  integrity: string;
  signature: Uint8Array;
}

export interface AttackOptions {
  network: Network;
  deployment: Deployment;
  registry: string;
  /** The hijacked release, as npm signed it, and the last good one. */
  release: SignedRelease;
  before: string;
  /** Challenge window in seconds. */
  window: number;
  /** GitHub's number for the repository that builds the package. */
  repository: string;
  /** An existing record of the package with a paid-in bounty. Without it, the run makes its own. */
  owner?: string;
  /** The bot. Without it, the run makes its own. */
  hunter?: Keypair;
  onEvent?: (event: AttackEvent) => void;
}

const XLM = 10_000_000n;
export const BALANCE = 5_000n * XLM;
export const THEFT = 3_000n * XLM;
export const RENT = 200n * XLM;
const FEE = 50n * XLM;
/** High enough for the theft, so that only the lock stands in its way. */
const DAILY_LIMIT = 4_000n * XLM;
const QUEUE_DELAY = 86_400;
/** Registry error. */
const CHALLENGE_OPEN = 20;

const sleep = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1_000));

export async function runAttack(options: AttackOptions): Promise<AttackResult> {
  const { network, deployment, registry, release, before, repository, window, onEvent } = options;
  const { networkPassphrase } = network;
  const { token, policy, deviceVerifier } = deployment;
  const server = createServer(network);
  const events: AttackEvent[] = [];
  const report = (step: Step, { hash, closedAt }: Receipt) => {
    const event = { step, hash, at: closedAt.toISOString() };
    events.push(event);
    onEvent?.(event);
  };
  const succeeded = (receipt: Receipt) => {
    if (!receipt.succeeded) throw new Error(`Transaction ${receipt.hash} failed`);
    return receipt;
  };
  const send = async (source: Keypair, operation: xdr.Operation) =>
    succeeded(await invoke(server, networkPassphrase, source, operation));
  const clientOf = (source: Keypair) =>
    new registryContract.Client({
      contractId: registry,
      ...network,
      server,
      publicKey: source.publicKey(),
    });
  const call = async <T>(source: Keypair, prepared: Promise<AssembledTransaction<T>>) =>
    succeeded(await sendCall(server, await prepared, source));

  // `user` owns both accounts with one key, and `thief` has a copy of it.
  const user = Keypair.random();
  const secondDevice = Keypair.random();
  const thief = Keypair.random();
  const landlord = Keypair.random();
  const hunter = options.hunter ?? Keypair.random();
  const team = Keypair.random();
  const newcomers = [user, thief, landlord];
  if (!options.hunter) newcomers.push(hunter);
  if (!options.owner) newcomers.push(team);
  await Promise.all(newcomers.map((account) => requestTestMoney(server, account.publicKey())));

  const owner = options.owner ?? team.publicKey();
  const record = { name: utf8(release.name), owner };
  if (!options.owner) {
    const baseline = buildBaseline([before]);
    const rule = { ...record, repository: utf8(repository), baseline, fee: FEE, window: BigInt(window) };
    await call(team, clientOf(team).watch(rule, CALL_OPTIONS));
  }

  const salt = crypto.getRandomValues(new Uint8Array(32));
  const { name, version, integrity, signature } = release;
  const parties = { owner, hunter: hunter.publicKey() };
  const seal = async () => {
    const hash = sealHash({ name, version, signature, ...parties, salt });
    const { ledger } = await call(hunter, clientOf(hunter).seal({ hash }, CALL_OPTIONS));
    await nextLedger(server, ledger);
  };
  const createVault = async () => {
    const first: VaultSigner = { kind: "delegated", address: user.publicKey(), sign: user };
    const second: VaultSigner = {
      kind: "external",
      verifier: deviceVerifier,
      key: secondDevice.rawPublicKey(),
      sign: (digest) => secondDevice.sign(digest),
    };
    const settings = {
      registry,
      packages: [{ name, owner }],
      token,
      recipients: [landlord.publicKey()],
      dailyLimit: DAILY_LIMIT,
      queueDelay: QUEUE_DELAY,
    };
    const { returnValue } = await send(
      user,
      Operation.createCustomContract({
        address: Address.fromString(user.publicKey()),
        wasmHash: fromHex(deployment.vaultWasm),
        constructorArgs: vaultArguments({ signers: [first, second], policy, settings }),
        salt: crypto.getRandomValues(new Uint8Array(32)),
      }),
    );
    const vault = returnValue as string;
    const deposit = { from: user.publicKey(), to: vault, amount: BALANCE };
    return { vault, first, deposited: await send(user, transfer(token, deposit)) };
  };
  const payIn = async () => {
    if (options.owner) return;
    await call(team, clientOf(team).fund({ ...record, amount: 2n * FEE }, CALL_OPTIONS));
  };
  const [{ vault, first, deposited }] = await Promise.all([createVault(), seal(), payIn()]);

  const fromVault = async (source: Keypair, operation: xdr.Operation): Promise<Transaction> => {
    const signed = await prepareVaultCall(server, networkPassphrase, {
      vault,
      source: source.publicKey(),
      operation,
      signers: [first],
    });
    signed.sign(source);
    return signed;
  };
  // Preparing runs the vault's rules, so this fails unless the theft is valid at this moment.
  const loot = { to: thief.publicKey(), amount: THEFT };
  const fromProtected = await fromVault(thief, transfer(token, { from: vault, ...loot }));
  report("ready", deposited);

  const evidence = {
    ...record,
    version: utf8(version),
    integrity: utf8(integrity),
    signature,
    hunter: hunter.publicKey(),
    salt,
    key_index: 0,
  };
  const claim = await call(hunter, clientOf(hunter).accuse(evidence, CALL_OPTIONS));
  report("claimed", claim);

  const stealFromPlain = async () => {
    const theft = transfer(token, { from: user.publicKey(), ...loot });
    report("stolen", await send(user, theft));
  };
  const stealFromVault = async () => {
    const receipt = await submit(server, fromProtected);
    if (receipt.succeeded) throw new Error("The vault paid the thief");
    if (!receipt.errors.some((code) => policyContract.Errors[code as 1]?.message === "Caution")) {
      throw new Error(`The thief was refused for another reason: ${receipt.hash}`);
    }
    report("refused", receipt);
  };
  const payRent = async () => {
    const rent = transfer(token, { from: vault, to: landlord.publicKey(), amount: RENT });
    report("rent", succeeded(await submit(server, await fromVault(landlord, rent))));
  };
  await Promise.all([stealFromPlain(), stealFromVault(), payRent()]);

  await sleep(Math.max(0, window - (Date.now() - claim.closedAt.getTime()) / 1_000));
  for (let attempt = 0; ; attempt++) {
    try {
      const decided = { ...record, version: utf8(version) };
      report("settled", await call(landlord, clientOf(landlord).settle(decided, CALL_OPTIONS)));
      break;
    } catch (error) {
      // The ledger's clock may be a few seconds behind ours.
      const early = error instanceof CallRefused && error.errors.includes(CHALLENGE_OPEN);
      if (!early || attempt === 10) throw error;
      await sleep(2);
    }
  }
  return {
    plain: user.publicKey(),
    vault,
    thief: thief.publicKey(),
    landlord: landlord.publicKey(),
    owner,
    events,
    steal: async (to, amount) =>
      submit(server, await fromVault(thief, transfer(token, { from: vault, to, amount }))),
  };
}
