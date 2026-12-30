import {
  CallRefused,
  UnsupportedRecordError,
  fromHex,
  getBuild,
  getNpmKeys,
  getPackage,
  getTags,
  getTimeProof,
  readBuildProof,
  toHex,
  verifyBuildProof,
  verifyNpmSignature,
  verifyTimeProof,
  type Build,
  type BuildProof,
  type Heartbeat,
  type NpmKey,
  type NpmOptions,
  type Package,
  type PackageRef,
  type Receipt,
  type RecordState,
  type RegistryConfig,
  type Release,
  type ReleaseState,
  type TimeProof,
} from "@fusebell/core";
import type { Chain, Proof } from "./chain.js";
import type { Evidence, EvidenceStore } from "./evidence.js";

/** npm may list a release moments before its publish record. In 72 releases it took 16 at most. */
const RECHECK_SECONDS = 30;
/** Less than the minute between two rounds, or a round a moment early would skip it. */
const HEARTBEAT_SECONDS = 45;
/** A watcher that is silent for longer has stopped. */
const SILENCE_SECONDS = 600;
/** Vercel ends a round after 60 seconds. Sealing and opening a report takes about 14. */
const SENDING_SECONDS = 40;
/** How long one package may read before the others get a turn. */
const READING_SECONDS = 10;
const NPM_PATIENCE_MS = 8_000;
const XLM = 10_000_000n;
/** For fees. */
const MIN_BALANCE = 10n * XLM;
/** How long a release that npm removed too early counts as a problem. */
const LOST_SECONDS = 86_400;
/** Tags can be moved back between two looks, so the full document is read regularly too. */
const FULL_READ_SECONDS = 60;

/** Refusals that mean someone else was faster, or that the ledger's clock is slightly behind. */
const LOST_RACE = new Set([
  13, // NotReportable
  18, // ClaimNotFound
  19, // ClaimPending
  20, // ChallengeOpen
]);

export type State =
  /** Nothing left to do for this release. */
  | "closed"
  /** Rule A: the team approved this file in time. */
  | "approved"
  /** Rule B: the package's own repository built it. */
  | "recorded"
  /** Rule B: too fresh to say that the record is missing. */
  | "waiting"
  /** A claim is open and nobody can decide it yet. */
  | "claimed"
  /** Rule B: not claimed, because a claim or an incident is open already, or the rule has ended. */
  | "held"
  /** npm removed the release before this watcher saw its signature. */
  | "lost"
  /** Another hunter was faster. The next round shows the outcome. */
  | "contested"
  /** This round sent a transaction. */
  | "reported"
  | "accused"
  | "refuted"
  | "settled";

export interface Finding {
  name: string;
  version: string;
  state: State;
  /** Transaction this round sent. */
  hash?: string;
  /** Time from npm's publication to the ledger that holds the transaction. */
  secondsAfterPublication?: number;
}

/** What to do about a release. `state` is what it will be once `send` succeeded. */
type Outcome = Omit<Finding, "name" | "version"> & {
  urgent?: boolean;
  send?: () => Promise<Receipt>;
};

export interface TickResult {
  at: string;
  status: "ok" | "degraded";
  /** Why the watcher cannot promise to see everything. */
  problems: string[];
  /** Every release published since the records were made. */
  findings: Finding[];
}

/** Saves downloads between the rounds of one process. A round also works without it. */
export type Memory = Map<string, { document: Package; readAt: number }>;

export interface WatcherConfig {
  chain: Chain;
  packages: PackageRef[];
  evidence: EvidenceStore;
  memory?: Memory;
  npm?: NpmOptions;
  /** How long npm may take for one answer. */
  npmPatienceMs?: number;
  /** Watchers that should be alive too. */
  peers?: { name: string; address: string }[];
  /** Current time in milliseconds. */
  now?: () => number;
}

/** Something a round sends to Stellar. */
interface Job {
  /** Whether accounts wait for it. */
  urgent: boolean;
  send: () => Promise<void>;
}

type Note = (subject: string, error: unknown) => void;

/** Looks at every watched package once and does whatever is due. Two watchers never collide. */
export async function tick(config: WatcherConfig): Promise<TickResult> {
  const { chain, npmPatienceMs = NPM_PATIENCE_MS, now = Date.now } = config;
  const started = now();
  const problems: string[] = [];
  const findings: Finding[] = [];
  const note: Note = (subject, error) =>
    problems.push(`${subject}: ${error instanceof Error ? error.message : String(error)}`);

  let beaten: Heartbeat | null | undefined;
  const beat = async () => {
    try {
      beaten ??= await chain.heartbeat();
      const due = !beaten || now() - beaten.at.getTime() >= HEARTBEAT_SECONDS * 1_000;
      const changed = beaten?.status.startsWith("ok") !== (problems.length === 0);
      if (!due && !changed) return;
      const next = { at: new Date(now()), status: problems.length ? `degraded: ${problems[0]}` : "ok" };
      await chain.beat(next.status, next.at);
      beaten = next;
    } catch (error) {
      note("heartbeat", error);
    }
  };

  const npm = { ...config.npm, fetch: impatient(config.npm?.fetch ?? fetch, npmPatienceMs) };
  const limited = { ...config, npm };
  try {
    const [settings, npmKeys, stored] = await Promise.all([
      chain.config(),
      getNpmKeys(npm).catch((error: unknown) => {
        note("npm keys", error);
        return [];
      }),
      config.evidence.load(note).catch((error: unknown) => {
        note("saved evidence", error);
        return [];
      }),
    ]);
    const records = await Promise.all(
      config.packages.map(async (ref) => {
        try {
          const record = await chain.record(ref);
          if (!record) throw new Error("no record for this owner");
          return { ref, record };
        } catch (error) {
          note(ref.name, error);
          return null;
        }
      }),
    );
    const known = records.filter((entry) => entry !== null);
    for (const { ref, record } of known) {
      const active = knownKeys(settings, record).filter(({ since }) => since <= now() / 1_000);
      const counts = ({ point }: NpmKey) =>
        point !== null && active.some(({ key }) => toHex(key) === toHex(point));
      if (npmKeys.some((key) => !key.expires && !counts(key))) {
        problems.push(`${ref.name}: npm has a signing key that does not count for the record`);
      }
    }

    let queues = known.map(({ ref, record }) =>
      new PackageRound(limited, settings, ref, record, stored, note, findings).jobs(),
    );
    const inTime = () => now() - started < SENDING_SECONDS * 1_000;
    // Reading runs side by side. Sending uses one account, so it goes one by one, and each package
    // gets its turn before any gets a second one.
    while (queues.length && inTime()) {
      const steps = await Promise.all(queues.map((queue) => queue.next()));
      queues = queues.filter((_, i) => !steps[i]!.done);
      const jobs = steps.flatMap(({ done, value }) => (done || !value ? [] : [value]));
      for (const job of jobs.sort((a, b) => Number(b.urgent) - Number(a.urgent))) {
        if (!inTime()) break;
        await job.send();
        // The host may end a long round, so the sign of life does not wait for all jobs. It waits
        // for the first one, because it takes a ledger and a report must not lose that time.
        if (beaten === undefined) await beat();
      }
    }
    await checkBalance(chain, known.map(({ record }) => record)).catch((error: unknown) =>
      note("balance", error),
    );
  } catch (error) {
    note("Stellar", error);
  }
  await checkPeers(config, now()).catch((error: unknown) => note("other watchers", error));
  await beat();
  return {
    at: new Date(now()).toISOString(),
    status: problems.length ? "degraded" : "ok",
    problems,
    findings,
  };
}

/** One silent server must not stop the whole round. */
function impatient(send: typeof fetch, patienceMs: number): typeof fetch {
  return (url, init) => send(url, { ...init, signal: AbortSignal.timeout(patienceMs) });
}

/** A claim needs a deposit as large as the bounty. */
async function checkBalance(chain: Chain, records: RecordState[]): Promise<void> {
  const deposits = records.filter(({ window }) => window !== null).map(({ fee }) => fee);
  const largest = deposits.reduce((a, b) => (a > b ? a : b), 0n);
  const balance = await chain.balance();
  if (balance >= 2n * largest + MIN_BALANCE) return;
  throw new Error(`only ${balance / XLM} XLM left`);
}

async function checkPeers({ chain, peers = [] }: WatcherConfig, now: number): Promise<void> {
  const beats = await Promise.all(peers.map(({ address }) => chain.heartbeat(address)));
  const silent = peers.filter((_, i) => {
    const at = beats[i]?.at.getTime() ?? 0;
    return now - at > SILENCE_SECONDS * 1_000;
  });
  if (silent.length) {
    throw new Error(`${silent.map(({ name }) => name).join(", ")}: no sign of life for 10 minutes`);
  }
}

class PackageRound {
  private readonly now: () => number;
  /** Versions whose publish record npm has mentioned, now or in an earlier round. */
  private readonly advertised = new Set<string>();
  private document: Package | null = null;
  /** While a claim or an incident is open, accounts are careful already. */
  private alarmed: boolean;

  constructor(
    private readonly config: WatcherConfig,
    private readonly settings: RegistryConfig,
    private readonly ref: PackageRef,
    private readonly record: RecordState,
    private readonly stored: Evidence[],
    private readonly note: Note,
    private readonly findings: Finding[],
  ) {
    this.now = config.now ?? Date.now;
    this.alarmed = record.open || record.pending > 0;
  }

  /**
   * Yields what has to be sent, the newest release first. The next release is judged only after
   * that was sent. Undefined means that reading took long and other packages should get a turn.
   */
  async *jobs(): AsyncGenerator<Job | undefined, void> {
    let states: Map<string, ReleaseState>;
    try {
      states = await this.read();
    } catch (error) {
      this.note(this.ref.name, error);
      return;
    }
    const collected = new Map<string, Evidence | Error | undefined>();
    // npm may remove a release at any moment, so every signature is saved before anything is sent.
    for (const version of states.keys()) {
      const evidence = await this.evidenceFor(version).catch((error: Error) => error);
      collected.set(version, evidence);
    }

    const later: Job[] = [];
    let since = this.now();
    for (const [version, state] of states) {
      if (this.now() - since > READING_SECONDS * 1_000) {
        yield undefined;
        since = this.now();
      }
      const job = await this.judge(version, state, collected.get(version));
      if (job?.urgent) yield job;
      else if (job) later.push(job);
    }
    yield* later;
  }

  /** What the registry says about every version that is not closed yet, in the order to judge. */
  private async read(): Promise<Map<string, ReleaseState>> {
    const { ref, record } = this;
    // Saved evidence still counts when npm does not answer.
    this.document = await this.readDocument().catch((error: unknown) => {
      this.note(`${ref.name} on npm`, error);
      return null;
    });
    const { document } = this;
    const stored = this.stored.filter(({ name }) => name === ref.name);
    const versions = new Set([
      ...(document?.allVersions ?? []),
      ...stored.map(({ version }) => version),
    ]);
    for (const { version, hasPublishRecord } of [...stored, ...(document?.releases ?? [])]) {
      if (hasPublishRecord) this.advertised.add(version);
    }
    const fresh = [...versions].filter((version) => !record.inBaseline(version));
    if (fresh.length === 0) return new Map();

    const states = await this.config.chain.releases(ref, fresh);
    const publishedAt = (version: string) => {
      const saved = stored.find((evidence) => evidence.version === version)?.publishedAt;
      return Date.parse(document?.publishedAt.get(version) ?? saved ?? "") || 0;
    };
    const open = [...states].filter(([version, state]) => {
      if (state.claim) return true;
      // Another file under the same version is not the sound one.
      const file = this.releaseOf(version)?.integrity ?? state.sound;
      const closed = state.violation || (state.sound !== null && state.sound === file);
      if (closed) this.findings.push({ name: ref.name, version, state: "closed" });
      return !closed;
    });
    // An open claim has a deadline, so it comes first.
    const order = ([version, { claim }]: [string, ReleaseState]) =>
      claim ? Infinity : publishedAt(version);
    return new Map(open.sort((a, b) => (order(a) === order(b) ? 0 : order(b) - order(a))));
  }

  private releaseOf(version: string): Release | undefined {
    return this.document?.releases.find((candidate) => candidate.version === version);
  }

  /** Decides about one release. Returns what has to be sent for it, if anything. */
  private async judge(
    version: string,
    state: ReleaseState,
    evidence: Evidence | Error | undefined,
  ): Promise<Job | undefined> {
    const finish = async (decide: () => Promise<Outcome>): Promise<Job | undefined> => {
      try {
        const outcome = await decide();
        const { send, urgent = true, ...finding } = outcome;
        if (!send) {
          this.findings.push({ name: this.ref.name, version, ...finding });
          return;
        }
        return {
          urgent,
          send: async () => {
            await finish(async () => {
              const receipt = await send();
              return { ...finding, ...this.sent(receipt, evidence) };
            });
          },
        };
      } catch (error) {
        if (error instanceof CallRefused && error.errors.some((code) => LOST_RACE.has(code))) {
          this.findings.push({ name: this.ref.name, version, state: "contested" });
        } else {
          this.note(`${this.ref.name}@${version}`, error);
        }
      }
    };
    return finish(async () => {
      // A claim already names the file, so its refutation needs no signature.
      if (state.claim) {
        return this.decideClaim(version, state.claim, evidence instanceof Error ? undefined : evidence);
      }
      if (evidence instanceof Error) throw evidence;
      if (!evidence) return this.lost(version);
      return this.record.window === null
        ? this.checkApproval(evidence, state.approval)
        : this.checkBuild(evidence);
    });
  }

  private lost(version: string): Outcome {
    const publishedAt = Date.parse(this.document?.publishedAt.get(version) ?? "");
    if (this.now() - publishedAt < LOST_SECONDS * 1_000) {
      this.note(
        `${this.ref.name}@${version}`,
        "npm removed it before this watcher saw its signature",
      );
    }
    return { state: "lost" };
  }

  private async readDocument(): Promise<Package> {
    const { memory, npm } = this.config;
    const { name } = this.ref;
    const known = memory?.get(name);
    if (known && this.now() - known.readAt < FULL_READ_SECONDS * 1_000) {
      const tags = await getTags(name, npm);
      if (sameTags(tags, known.document.tags)) return known.document;
    }
    const document = (await getPackage(name, { ...npm, fresh: true }))!;
    if (document.name !== name || document.allVersions.length === 0) {
      throw new Error("an unexpected document");
    }
    memory?.set(name, { document, readAt: this.now() });
    return document;
  }

  private async evidenceFor(version: string): Promise<Evidence | undefined> {
    const release = this.releaseOf(version);
    const known = this.stored.find((e) => e.name === this.ref.name && e.version === version);
    if (!known) return release && this.collect(release);
    if (release?.hasPublishRecord && !known.hasPublishRecord) {
      known.hasPublishRecord = true;
      await this.save(known);
    }
    return known;
  }

  /** A full disk must not keep this round from using the evidence. */
  private async save(evidence: Evidence): Promise<void> {
    await this.config.evidence.add(evidence).catch((error: unknown) =>
      this.note(`evidence of ${evidence.name}@${evidence.version}`, error),
    );
  }

  /** Checks npm's signature here and saves it at once, before npm can remove the release. */
  private async collect(release: Release): Promise<Evidence> {
    const { name, version, integrity } = release;
    // A key that does not count yet is good enough to save the evidence.
    const keys = knownKeys(this.settings, this.record);
    for (const { raw } of integrity ? release.signatures : []) {
      for (const { key } of keys) {
        const message = { name, version, integrity: integrity! };
        if (!(await verifyNpmSignature(Uint8Array.from(key), message, raw))) continue;
        const evidence: Evidence = {
          ...message,
          signature: toHex(raw),
          key: toHex(key),
          publishedAt: release.publishedAt?.toISOString() ?? null,
          hasPublishRecord: release.hasPublishRecord,
          seenAt: new Date(this.now()).toISOString(),
        };
        this.stored.push(evidence);
        await this.save(evidence);
        return evidence;
      }
    }
    // The signature may only be late, so the next round must not reuse this document.
    this.config.memory?.delete(name);
    throw new Error("no signature from a key the record knows");
  }

  /** Rule A. */
  private async checkApproval(evidence: Evidence, approval: ReleaseState["approval"]): Promise<Outcome> {
    let timeProof: TimeProof | null = null;
    if (approval && approval.integrity === evidence.integrity) {
      const countsFrom = approval.at + this.settings.approvalLag;
      if (countsFrom <= this.now() / 1_000) {
        if (publishedSeconds(evidence) >= countsFrom) return { state: "approved" };
        // Approved after publication. An earlier seal of ours or npm's dated record can show that.
        const sealedAt = await this.config.chain.sealedAt(this.proof(evidence));
        if (sealedAt === null || sealedAt >= countsFrom) {
          timeProof = await this.findRecord(evidence.version, evidence.integrity);
          if (!timeProof || timeProof.integratedTime >= countsFrom) {
            return { state: "approved" };
          }
        }
      }
    }
    const proof = this.proof(evidence);
    return { state: "reported", send: () => this.config.chain.report(proof, timeProof) };
  }

  /** Rule B. */
  private async checkBuild(evidence: Evidence): Promise<Outcome> {
    const { version, integrity } = evidence;
    const { chain } = this.config;
    const listedAt = Date.parse(evidence.publishedAt ?? evidence.seenAt);
    const early = this.now() - listedAt < RECHECK_SECONDS * 1_000;
    // Read at first sight: npm deletes the record together with the release.
    const build = await this.readBuild(version, evidence).catch((error: unknown) => {
      if (early) return null;
      throw error;
    });
    if (!build && early) return { state: "waiting" };
    const proof = await this.ownBuild(version, integrity, build, evidence);
    if (proof) {
      // On record, nobody can accuse it, also after npm removed the build record.
      const age = this.now() / 1_000 - Number(proof.loggedAt) / 1_000;
      const accepted = age <= this.settings.maxCertificateAge && !this.record.retired;
      return {
        state: "recorded",
        urgent: false,
        ...(accepted && { send: () => chain.recordBuild(this.ref, version, integrity, proof) }),
      };
    }
    if (this.alarmed || this.record.retired) return { state: "held" };
    const claim = this.proof(evidence);
    this.alarmed = true;
    return { state: "accused", send: () => chain.accuse(claim) };
  }

  private async decideClaim(
    version: string,
    claim: NonNullable<ReleaseState["claim"]>,
    evidence: Evidence | undefined,
  ): Promise<Outcome> {
    const { chain } = this.config;
    // npm removed the build record too. Whoever saw it has to decide.
    if (!evidence && !this.releaseOf(version)) return this.lost(version);
    const build = await this.readBuild(version, evidence);
    const proof = await this.ownBuild(version, claim.integrity, build, evidence);
    if (proof) return { state: "refuted", send: () => chain.refute(this.ref, version, proof) };
    if (this.now() / 1_000 < claim.at + this.record.window!) return { state: "claimed" };
    return { state: "settled", send: () => chain.settle(this.ref, version) };
  }

  /**
   * Returns null only if npm has no record. A record nobody can check, or one npm advertises but
   * does not deliver right now, raises an error: it must never lead to a claim or a settlement.
   */
  private async findRecord(version: string, integrity: string) {
    const { name } = this.ref;
    const proof = await getTimeProof(name, version, this.config.npm);
    const release = { name, version, integrity };
    if (proof && !(await verifyTimeProof(release, proof, this.settings.rekorKey))) {
      throw new UnsupportedRecordError("its signature does not match");
    }
    if (!proof && this.advertised.has(version)) throw new MissingRecordError();
    return proof;
  }

  /**
   * Asks npm once and keeps the answer. Returns null if npm has no record. Raises an error like
   * `findRecord`.
   */
  private async readBuild(version: string, evidence?: Evidence): Promise<Build | null> {
    if (evidence?.build) return evidence.build;
    const build = await getBuild(this.ref.name, version, this.config.npm);
    if (!build && this.advertised.has(version)) throw new MissingRecordError();
    if (build && evidence) {
      evidence.build = build;
      await this.save(evidence);
    }
    return build;
  }

  /**
   * Returns the proof that the package's own repository built this file. Null means that another
   * one did: a thief who publishes from a repository of their own gets a record too.
   */
  private async ownBuild(
    version: string,
    integrity: string,
    build: Build | null,
    evidence?: Evidence,
  ): Promise<BuildProof | null> {
    // Before anything else about the record: a thief must not hide behind one we cannot read.
    if (build?.repository !== this.record.repository) return null;
    const release = { name: this.ref.name, version, integrity };
    try {
      const proof = readBuildProof(build!);
      if (proof && !(await verifyBuildProof(release, proof))) {
        throw new UnsupportedRecordError("its signatures do not match");
      }
      return proof;
    } catch (error) {
      // npm may have sent a damaged one. The next round asks again.
      if (evidence) delete evidence.build;
      throw error;
    }
  }

  private proof({ version, integrity, signature, key }: Evidence): Proof {
    const keys = knownKeys(this.settings, this.record);
    const keyIndex = keys.findIndex((known) => toHex(known.key) === key);
    if (keyIndex === -1) throw new Error("signed by a key the record does not know");
    if (keys[keyIndex]!.since > this.now() / 1_000) {
      throw new Error("signed by a key that does not count for the record yet");
    }
    return { ...this.ref, version, integrity, signature: fromHex(signature), keyIndex };
  }

  private sent({ hash, closedAt }: Receipt, evidence: Evidence | Error | undefined) {
    const publishedAt = evidence instanceof Error ? null : evidence?.publishedAt;
    if (!publishedAt) return { hash };
    const seconds = (closedAt.getTime() - Date.parse(publishedAt)) / 1_000;
    return { hash, secondsAfterPublication: Math.round(seconds) };
  }
}

/** npm said that a record exists. Its absence now must never count as a missing record. */
class MissingRecordError extends Error {
  constructor() {
    super("npm lists a publish record but does not deliver it");
  }
}

/** npm's keys as the registry numbers them: the built-in one is first and always counts. */
function knownKeys({ npmKey }: RegistryConfig, { extraKeys }: RecordState) {
  return [{ key: npmKey, since: 0 }, ...extraKeys];
}

function publishedSeconds({ publishedAt }: Evidence): number {
  return publishedAt ? Date.parse(publishedAt) / 1_000 : 0;
}

function sameTags(a: Record<string, string>, b: Record<string, string>): boolean {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}
