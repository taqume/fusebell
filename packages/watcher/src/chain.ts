import {
  CALL_OPTIONS,
  CallRefused,
  concat,
  createServer,
  heartbeatOperation,
  invoke,
  nextLedger,
  readHeartbeat,
  readRecord,
  readRegistryConfig,
  readReleases,
  readSealTime,
  registry as registryClient,
  sealHash,
  sendCall,
  buildProofArgument,
  timeProofArgument,
  utf8,
  type BuildProof,
  type Heartbeat,
  type Network,
  type PackageRef,
  type Receipt,
  type RecordState,
  type RegistryConfig,
  type ReleaseState,
  type TimeProof,
} from "@fusebell/core";
import { hash, type Keypair } from "@stellar/stellar-sdk/base";
import type { AssembledTransaction } from "@stellar/stellar-sdk/contract";

export interface Proof extends PackageRef {
  version: string;
  integrity: string;
  signature: Uint8Array;
  keyIndex: number;
}

/** What a round needs from Stellar. Tests replace it. */
export interface Chain {
  config(): Promise<RegistryConfig>;
  record(ref: PackageRef): Promise<RecordState | null>;
  releases(ref: PackageRef, versions: string[]): Promise<Map<string, ReleaseState>>;
  /** Unix seconds of this hunter's own unopened seal, or null. */
  sealedAt(proof: Proof): Promise<number | null>;
  /** Seals the evidence and, one ledger later, opens it as a report. */
  report(proof: Proof, timeProof: TimeProof | null): Promise<Receipt>;
  /** Seals the evidence and, one ledger later, opens it as a claim. */
  accuse(proof: Proof): Promise<Receipt>;
  refute(ref: PackageRef, version: string, proof: BuildProof): Promise<Receipt>;
  settle(ref: PackageRef, version: string): Promise<Receipt>;
  /** Puts on record that the package's own repository built this file. */
  recordBuild(ref: PackageRef, version: string, integrity: string, proof: BuildProof): Promise<Receipt>;
  /** What this hunter owns, in stroops. */
  balance(): Promise<bigint>;
  /** Of another watcher, if an address is given. */
  heartbeat(watcher?: string): Promise<Heartbeat | null>;
  beat(status: string, at: Date): Promise<void>;
}

export function connect(options: { network: Network; registry: string; hunter: Keypair }): Chain {
  const { network, registry, hunter } = options;
  const { networkPassphrase } = network;
  const server = createServer(network);
  const address = hunter.publicKey();
  const client = new registryClient.Client({
    contractId: registry,
    ...network,
    server,
    publicKey: address,
  });

  const send = async <T>(call: Promise<AssembledTransaction<T>>): Promise<Receipt> => {
    const receipt = await sendCall(server, await call, hunter);
    if (!receipt.succeeded) throw new CallRefused(receipt.errors, `Failed: ${receipt.hash}`, receipt.refusedBy);
    return receipt;
  };

  /**
   * The salt follows from the hunter's key. A round that dies between seal and report can thus be
   * finished by the next one, although no secret was stored.
   */
  const sealOf = ({ name, owner, version, signature }: Proof) => {
    const salt = hash(hunter.sign(hash(concat(utf8(`fusebell ${name}@${version}`), signature))));
    return { salt, sealed: sealHash({ name, version, signature, owner, hunter: address, salt }) };
  };
  const seal = async (proof: Proof) => {
    const { salt, sealed } = sealOf(proof);
    // An interrupted round may have left it, and its time is worth keeping.
    if ((await readSealTime(server, registry, sealed)) !== null) return salt;
    const { ledger } = await send(client.seal({ hash: sealed }, CALL_OPTIONS));
    await nextLedger(server, ledger);
    return salt;
  };

  const evidenceArguments = async (proof: Proof) => ({
    name: utf8(proof.name),
    owner: proof.owner,
    version: utf8(proof.version),
    integrity: utf8(proof.integrity),
    signature: proof.signature,
    hunter: address,
    salt: await seal(proof),
    key_index: proof.keyIndex,
  });

  return {
    config: () => readRegistryConfig(server, registry),
    record: (ref) => readRecord(server, registry, ref),
    releases: (ref, versions) => readReleases(server, registry, ref, versions),
    sealedAt: (proof) => readSealTime(server, registry, sealOf(proof).sealed),
    report: async (proof, timeProof) =>
      send(
        client.report(
          {
            ...(await evidenceArguments(proof)),
            time_proof: timeProof ? timeProofArgument(timeProof) : undefined,
          },
          CALL_OPTIONS,
        ),
      ),
    accuse: async (proof) => send(client.accuse(await evidenceArguments(proof), CALL_OPTIONS)),
    refute: ({ name, owner }, version, proof) =>
      send(
        client.refute(
          {
            name: utf8(name),
            owner,
            version: utf8(version),
            proof: buildProofArgument(proof),
            to: address,
          },
          CALL_OPTIONS,
        ),
      ),
    settle: ({ name, owner }, version) =>
      send(client.settle({ name: utf8(name), owner, version: utf8(version) }, CALL_OPTIONS)),
    recordBuild: ({ name, owner }, version, integrity, proof) =>
      send(
        client.record_build(
          {
            name: utf8(name),
            owner,
            version: utf8(version),
            integrity: utf8(integrity),
            proof: buildProofArgument(proof),
          },
          CALL_OPTIONS,
        ),
      ),
    balance: async () => (await server.getAccountEntry(address)).balance,
    heartbeat: (watcher = address) => readHeartbeat(server, watcher),
    beat: async (status, at) => {
      const beat = await invoke(server, networkPassphrase, hunter, heartbeatOperation(status, at));
      if (!beat.succeeded) throw new Error(`transaction ${beat.hash} failed`);
    },
  };
}
