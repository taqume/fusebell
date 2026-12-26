import deployment from "../../../deployment.json";
import evidence from "../../../docs/evidence.json";
import { addressLink, count, facts, get, make, transactionLink } from "./dom.js";

/** The watchers' last signs of life, proven incidents and the contracts. */

interface Incident {
  /** Contracts here never change, so an older incident may be in an older registry. */
  registry: string;
  package: string;
  version: string;
  at: string;
  hash: string;
}

/** The slower watcher runs every five minutes, and its schedule may slip. */
const SILENT_AFTER_MS = 20 * 60_000;

const date = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

function ago(at: Date): string {
  const minutes = Math.round((Date.now() - at.getTime()) / 60_000);
  if (minutes < 1) return "less than a minute ago";
  if (minutes < 120) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

async function showWatchers(): Promise<void> {
  const { heartbeat } = await import("./live.js");
  await Promise.all(
    evidence.watchers.map(async ({ address }, i) => {
      const cell = get(`#watcher-${i}`);
      try {
        const beat = await heartbeat(address);
        const silent = !beat || Date.now() - beat.at.getTime() > SILENT_AFTER_MS;
        cell.className = silent || beat.status !== "ok" ? "problem" : "alive";
        cell.textContent = beat
          ? `${silent ? "Silent" : beat.status === "ok" ? "Watching" : beat.status}, last sign of life ${ago(beat.at)}`
          : "No sign of life yet";
      } catch {
        cell.className = "problem";
        cell.textContent = "Testnet does not answer right now";
      }
    }),
  );
}

async function showPackages(): Promise<void> {
  const { recordState } = await import("./live.js");
  await Promise.all(
    evidence.packages.map(async (ref, i) => {
      const cell = get(`#record-${i}`);
      try {
        const record = await recordState(ref);
        if (!record) throw new Error(`${ref.name} has no record`);
        const alarm = record.open ? "Incident open" : record.pending ? "Claim open" : "";
        cell.className = alarm ? "problem" : "alive";
        const past = record.count ? count(record.count, "incident") : "No incident";
        cell.textContent = `${alarm || "Quiet now"}. ${past} so far`;
      } catch {
        cell.className = "problem";
        cell.textContent = "Testnet does not answer right now";
      }
    }),
  );
}

export function startStatus(): void {
  const incidents = (evidence as { incidents?: Incident[] }).incidents ?? [];
  const contracts: [string, string][] = [
    ["Registry", deployment.registry],
    ["Account policy", deployment.policy],
    ["Passkey verifier", deployment.passkeyVerifier],
    ["Registry for the replay", deployment.replayRegistry],
  ];
  get("#status-body").append(
    make(
      "div",
      { className: "card" },
      make("h3", {}, "Watchers"),
      facts(
        evidence.watchers.map(({ name }, i) => [
          name,
          make("span", { id: `watcher-${i}` }, "Asking testnet"),
        ]),
      ),
    ),
    make(
      "div",
      { className: "card" },
      make("h3", {}, "Watched packages"),
      facts(
        evidence.packages.map(({ name }, i) => [
          name,
          make("span", { id: `record-${i}` }, "Asking testnet"),
        ]),
      ),
    ),
    make(
      "div",
      { className: "card" },
      make("h3", {}, "Proven incidents"),
      incidents.length
        ? facts(
            incidents.map(({ registry, package: name, version, at, hash }) => {
              const where = registry === deployment.registry ? "" : ", on an earlier registry";
              const text = `${name} ${version}${where}. `;
              return [date(at), make("span", {}, text, transactionLink(hash))];
            }),
          )
        : make("p", {}, "None recorded when this page was built."),
    ),
    make(
      "div",
      { className: "card" },
      make("h3", {}, "Contracts on testnet"),
      facts(contracts.map(([name, address]) => [name, addressLink(address)])),
    ),
  );
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    seen.disconnect();
    void showWatchers();
    void showPackages();
  });
  seen.observe(get("#status"));
}
