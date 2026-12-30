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
  type NpmKey,
  type NpmOptions,
  type Package,
  type PackageRef,
  type Receipt,
  type RecordState,
  type RegistryConfig,
  type Release,
  type ReleaseState,
} from "@fusebell/core";
import type { Chain, Proof } from "./chain.js";
import type { Evidence, EvidenceStore } from "./evidence.js";

/** npm may list a release moments before its publish record. */
const RECHECK_SECONDS = 60;
const HEARTBEAT_SECONDS = 60;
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
  /** Current time in milliseconds. */
  now?: () => number;
}

/** Looks at every watched package once and does whatever is due. Two watchers never collide. */
export async function tick(config: WatcherConfig): Promise<TickResult> {
  const { chain, now = Date.now } = config;
  const problems: string[] = [];
  const findings: Finding[] = [];
  const note = (subject: string, error: unknown) =>
    problems.push(`${subject}: ${error instanceof Error ? error.message : String(error)}`);

  try {
    const settings = await chain.config();
    const npmKeys = await getNpmKeys(config.npm).catch((error: unknown) => {
      note("npm keys", error);
      return [];
    });
    const stored = await config.evidence.load();
    for (const ref of config.packages) {
      try {
        const record = await chain.record(ref);
        if (!record) throw new Error("no record for this owner");
        const active = knownKeys(settings, record).filter(({ since }) => since <= now() / 1_000);
        const counts = ({ point }: NpmKey) =>
          point !== null && active.some(({ key }) => toHex(key) === toHex(point));
        if (npmKeys.some((key) => !key.expires && !counts(key))) {
          problems.push(`${ref.name}: npm has a signing key that does not count for the record`);
        }
        const round = new PackageRound(config, settings, ref, record, stored, note);
        findings.push(...(await round.run()));
      } catch (error) {
        note(ref.name, error);
      }
    }
  } catch (error) {
    note("Stellar", error);
  }

  try {
    const last = await chain.heartbeat();
    const due = !last || now() - last.at.getTime() >= HEARTBEAT_SECONDS * 1_000;
    const changed = last?.status.startsWith("ok") !== (problems.length === 0);
    const text = problems.length ? `degraded: ${problems[0]}` : "ok";
    if (due || changed) await chain.beat(text, new Date(now()));
  } catch (error) {
    note("heartbeat", error);
  }
  return {
    at: new Date(now()).toISOString(),
    status: problems.length ? "degraded" : "ok",
    problems,
    findings,
  };
}

class PackageRound {
  private readonly now: () => number;
  /** Versions whose publish record npm has mentioned, now or in an earlier round. */
  private readonly advertised = new Set<string>();

  constructor(
    private readonly config: WatcherConfig,
    private readonly settings: RegistryConfig,
    private readonly ref: PackageRef,
    private readonly record: RecordState,
    private readonly stored: Evidence[],
    private readonly note: (subject: string, error: unknown) => void,
  ) {
    this.now = config.now ?? Date.now;
  }

  async run(): Promise<Finding[]> {
    const { ref, record } = this;
    // Saved evidence still counts when npm does not answer.
    const document = await this.readDocument().catch((error: unknown) => {
      this.note(`${ref.name} on npm`, error);
      return null;
    });
    const stored = this.stored.filter(({ name }) => name === ref.name);
    const versions = new Set([
      ...(document?.allVersions ?? []),
      ...stored.map(({ version }) => version),
    ]);
    for (const { version, hasPublishRecord } of [...stored, ...(document?.releases ?? [])]) {
      if (hasPublishRecord) this.advertised.add(version);
    }
    const fresh = [...versions].filter((version) => !record.inBaseline(version));
    if (fresh.length === 0) return [];

    const states = await this.config.chain.releases(ref, fresh);
    const findings: Finding[] = [];
    for (const version of fresh) {
      const state = states.get(version)!;
      const base = { name: ref.name, version };
      const release = document?.releases.find((candidate) => candidate.version === version);
      // Another file under the same version is not the sound one.
      const sound = state.sound && (!release || release.integrity === state.sound);
      if (state.violation || sound) {
        findings.push({ ...base, state: "closed" });
        continue;
      }
      try {
        // A claim already names the file, so its refutation needs no signature.
        const outcome = state.claim
          ? await this.decideClaim(version, state.claim)
          : await this.handle(state, await this.evidenceFor(version, release));
        findings.push({ ...base, ...outcome });
        const publishedAt = Date.parse(document?.publishedAt.get(version) ?? "");
        if (outcome.state === "lost" && this.now() - publishedAt < LOST_SECONDS * 1_000) {
          throw new Error("npm removed it before this watcher saw its signature");
        }
      } catch (error) {
        if (error instanceof CallRefused && error.errors.some((code) => LOST_RACE.has(code))) {
          findings.push({ ...base, state: "contested" });
        } else {
          this.note(`${ref.name}@${version}`, error);
        }
      }
    }
    return findings;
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
    memory?.set(name, { document, readAt: this.now() });
    return document;
  }

  private async evidenceFor(version: string, release?: Release): Promise<Evidence | undefined> {
    const known = this.stored.find((e) => e.name === this.ref.name && e.version === version);
    if (!known) return release && this.collect(release);
    if (release?.hasPublishRecord && !known.hasPublishRecord) {
      known.hasPublishRecord = true;
      await this.config.evidence.add(known);
    }
    return known;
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
        await this.config.evidence.add(evidence);
        this.stored.push(evidence);
        return evidence;
      }
    }
    // The signature may only be late, so the next round must not reuse this document.
    this.config.memory?.delete(name);
    throw new Error("no signature from a key the record knows");
  }

  private async handle(
    state: ReleaseState,
    evidence: Evidence | undefined,
  ): Promise<Omit<Finding, "name" | "version">> {
    if (!evidence) return { state: "lost" };
    return this.record.window === null
      ? this.checkApproval(evidence, state.approval)
      : this.checkPublishRecord(evidence);
  }

  /** Rule A. */
  private async checkApproval(evidence: Evidence, approval: ReleaseState["approval"]) {
    let timeProof = null;
    if (approval && approval.integrity === evidence.integrity) {
      const countsFrom = approval.at + this.settings.approvalLag;
      if (countsFrom <= this.now() / 1_000) {
        if (publishedSeconds(evidence) >= countsFrom) return { state: "approved" as const };
        // Approved after publication. An earlier seal of ours or npm's dated record can show that.
        const sealedAt = await this.config.chain.sealedAt(this.proof(evidence));
        if (sealedAt === null || sealedAt >= countsFrom) {
          timeProof = await this.findRecord(evidence.version, evidence.integrity);
          if (!timeProof || timeProof.integratedTime >= countsFrom) {
            return { state: "approved" as const };
          }
        }
      }
    }
    const receipt = await this.config.chain.report(this.proof(evidence), timeProof);
    return this.sent("reported", receipt, evidence);
  }

  /** Rule B. */
  private async checkPublishRecord(evidence: Evidence) {
    const listedAt = Date.parse(evidence.publishedAt ?? evidence.seenAt);
    if (this.now() - listedAt < RECHECK_SECONDS * 1_000) {
      return { state: "waiting" as const };
    }
    if (await this.findBuild(evidence.version, evidence.integrity)) {
      return { state: "recorded" as const };
    }
    return this.sent("accused", await this.config.chain.accuse(this.proof(evidence)), evidence);
  }

  private async decideClaim(version: string, claim: NonNullable<ReleaseState["claim"]>) {
    const { chain } = this.config;
    const proof = await this.findBuild(version, claim.integrity);
    if (proof) {
      return this.sent("refuted", await chain.refute(this.ref, version, proof));
    }
    if (this.now() / 1_000 < claim.at + this.record.window!) return { state: "claimed" as const };
    return this.sent("settled", await chain.settle(this.ref, version));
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
   * Returns null if npm has no record, or a valid one that names another repository: a thief who
   * publishes from a repository of their own gets a record too. Raises an error like `findRecord`.
   */
  private async findBuild(version: string, integrity: string) {
    const { name } = this.ref;
    const build = await getBuild(name, version, this.config.npm);
    if (!build && this.advertised.has(version)) throw new MissingRecordError();
    // Before anything else about the record: a thief must not hide behind one we cannot read.
    if (build?.repository !== this.record.repository) return null;
    const proof = readBuildProof(build!);
    if (proof && !(await verifyBuildProof({ name, version, integrity }, proof))) {
      throw new UnsupportedRecordError("its signatures do not match");
    }
    return proof;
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

  private sent(state: State, receipt: Receipt, evidence?: Evidence) {
    const published = evidence?.publishedAt && Date.parse(evidence.publishedAt);
    return {
      state,
      hash: receipt.hash,
      ...(published && {
        secondsAfterPublication: Math.round((receipt.closedAt.getTime() - published) / 1_000),
      }),
    };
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
