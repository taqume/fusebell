import {
  assessDependencyRule,
  isGuarded,
  judgeDependencies,
  judgeRegistered,
  readLockfile,
  readPackages,
  type Approval,
  type Dependency,
  type Package,
  type Reason,
  type Release,
} from "@fusebell/core";
import deployment from "../../../deployment.json";
import knownHijacks from "../data/past-hijacks.json";
import { Problem } from "./language.js";
import { server } from "./live.js";
import { findPastHijacks, type PastMatch } from "./past.js";

/** Judges a visitor's lock file with the rules of `fusebell gate`. */

export interface ScanResult {
  wait: Reason[];
  approved: Approval[];
  /** Packages that the dependency rule fits. */
  watchable: string[];
  /** False if Stellar did not answer, so that no team's approval was read. */
  asked: boolean;
}

const KNOWN = knownHijacks.flatMap(({ releases }) => releases);

export class Project {
  /** Known hijacks that this project's ranges accept. They change nothing in the gate's result. */
  readonly past: PastMatch[];
  readonly #dependencies: Dependency[];
  /** Packages npm still has to answer for, those the project names itself first. */
  #waiting: string[];
  readonly #answered = new Set<string>();
  readonly #releases = new Map<string, Release>();
  readonly #guarded: Package[] = [];
  readonly #watchable: string[] = [];

  /** The text comes from a visitor and may be anything. */
  constructor(lockfile: string) {
    try {
      const { dependencies, direct, requests } = readLockfile(lockfile);
      this.#dependencies = dependencies;
      const names = new Set(dependencies.filter(({ outside }) => !outside).map(({ name }) => name));
      this.past = findPastHijacks(requests, KNOWN);
      this.#waiting = [...names].sort((a, b) => Number(direct.has(b)) - Number(direct.has(a)));
    } catch {
      throw new Problem("This is no lock file of npm 7, pnpm 8 or Yarn, or of a later version.");
    }
    if (!this.#dependencies.length) throw new Problem("This lock file names no packages.");
  }

  /** Whether the lock file has no digest that npm knows. */
  get uncompared(): boolean {
    return this.#dependencies.some(({ ownChecksum }) => ownChecksum);
  }

  get waiting(): number {
    return this.#waiting.length;
  }

  get answered(): number {
    return this.#answered.size;
  }

  /** Asks npm for the next packages. Those without an answer stay in line. */
  async ask(count: number, signal: AbortSignal, onAnswer: () => void): Promise<void> {
    await readPackages(
      this.#waiting.slice(0, count),
      (name, pkg) => {
        this.#answered.add(name);
        if (pkg) this.#keep(name, pkg);
        onAnswer();
      },
      { signal, onFailure: () => {} },
    );
    this.#waiting = this.#waiting.filter((name) => !this.#answered.has(name));
  }

  /** npm's answers are long. Only what the rules need stays in memory. */
  #keep(name: string, pkg: Package): void {
    const installed = this.#dependencies.filter((dependency) => dependency.name === name);
    const versions = new Set(installed.map(({ version }) => version));
    for (const release of pkg.releases) {
      if (versions.has(release.version)) this.#releases.set(`${name}@${release.version}`, release);
    }
    if (isGuarded(pkg)) this.#guarded.push(pkg);
    if (assessDependencyRule(pkg).offered) this.#watchable.push(name);
  }

  async judge(): Promise<ScanResult> {
    const known = this.#dependencies.filter(({ name, outside }) => outside || this.#answered.has(name));
    const registered = await judgeRegistered(server, deployment.registry, known, this.#guarded).catch(
      () => null,
    );
    const { reasons, approved, vouched } = registered ?? { reasons: [], approved: [] };
    return {
      wait: [
        ...reasons,
        ...judgeDependencies(known, {
          releases: this.#releases,
          now: Date.now(),
          ...(vouched && { vouched }),
        }),
      ],
      approved: approved.filter(({ owner }) => owner),
      watchable: this.#watchable.toSorted(),
      asked: registered !== null,
    };
  }
}
