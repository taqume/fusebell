import deployment from "../../../deployment.json";
import evidence from "../../../docs/evidence.json";
import { addressLink, facts, get, make, phone, transactionLink } from "./dom.js";
import { follow, locale, say, t, write, type Message } from "./language.js";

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
/** Older ones lie behind a press. */
const NEWEST = 3;

const date = (iso: string) =>
  new Date(iso).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });

function ago(at: Date): string {
  const minutes = Math.round((Date.now() - at.getTime()) / 60_000);
  if (minutes < 1) return t("less than a minute ago");
  if (minutes < 120) return t("{minutes} min ago", { minutes });
  return t("{hours} h ago", { hours: Math.round(minutes / 60) });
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
        if (!beat) {
          write(cell, "No sign of life yet");
          return;
        }
        // Another status is the watcher's own word for what is wrong.
        const state = silent ? say("Silent") : beat.status === "ok" ? say("Watching") : beat.status;
        cell.replaceChildren(state, ", ", say("seen {ago}", { ago: () => ago(beat.at) }));
      } catch {
        cell.className = "problem";
        write(cell, "Testnet does not answer right now");
      }
    }),
  );
}

const describePast = (incidents: number) =>
  incidents === 0
    ? say("No incident so far")
    : incidents === 1
      ? say("1 incident so far")
      : say("{count} incidents so far", { count: incidents });

async function showPackages(): Promise<void> {
  const { recordState } = await import("./live.js");
  await Promise.all(
    evidence.packages.map(async (ref, i) => {
      const cell = get(`#record-${i}`);
      try {
        const record = await recordState(ref);
        if (!record) throw new Error(`${ref.name} has no record`);
        cell.className = record.open || record.pending ? "problem" : "alive";
        const now = record.open ? "Incident open" : record.pending ? "Claim open" : "Quiet now";
        cell.replaceChildren(say(now), ". ", describePast(record.count));
      } catch {
        cell.className = "problem";
        write(cell, "Testnet does not answer right now");
      }
    }),
  );
}

const listIncidents = (incidents: Incident[]) =>
  facts(
    incidents.map(({ registry, package: name, version, at, hash }) => [
      follow(() => date(at)),
      make(
        "span",
        {},
        `${name} ${version} `,
        ...(registry === deployment.registry ? [] : [say("on an earlier registry"), " "]),
        transactionLink(hash),
      ),
    ]),
  );

export function startStatus(): void {
  const incidents = ((evidence as { incidents?: Incident[] }).incidents ?? []).toReversed();
  const older = incidents.slice(NEWEST);
  const contracts: [Message, string][] = [
    ["Registry", deployment.registry],
    ["Account policy", deployment.policy],
    ["Passkey verifier", deployment.passkeyVerifier],
    ["Registry for the replay", deployment.replayRegistry],
  ];
  const asking = (id: string) => make("span", { id }, say("Asking testnet"));
  const part = (title: Message, content: Node) => make("div", {}, make("h3", {}, say(title)), content);
  /** On a phone it lies behind its title. */
  const more = (title: Message, content: Node) =>
    phone.matches
      ? make("details", { className: "more" }, make("summary", {}, make("h3", {}, say(title))), content)
      : part(title, content);
  get("#status-body").append(
    part(
      "Watchers",
      facts(evidence.watchers.map(({ name }, i) => [say(name as Message), asking(`watcher-${i}`)])),
    ),
    more(
      "Watched packages",
      facts(evidence.packages.map(({ name }, i) => [document.createTextNode(name), asking(`record-${i}`)])),
    ),
    more(
      "Proven incidents",
      incidents.length
        ? make(
            "div",
            {},
            listIncidents(incidents.slice(0, NEWEST)),
            ...(older.length
              ? [
                  make(
                    "details",
                    {},
                    make("summary", {}, say("{count} earlier ones", { count: older.length })),
                    listIncidents(older),
                  ),
                ]
              : []),
          )
        : make("p", {}, say("None recorded when this page was built.")),
    ),
    more("Contracts on testnet", facts(contracts.map(([name, address]) => [name, addressLink(address)]))),
  );
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    seen.disconnect();
    void showWatchers();
    void showPackages();
  });
  seen.observe(get("#status"));
}
