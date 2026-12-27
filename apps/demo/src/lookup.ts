import measured from "../../../docs/measurements/stellar-packages.json";
import { explain, facts, get, make, phone } from "./dom.js";
import { Problem, follow, locale, say, t } from "./language.js";
import type { PackageReport } from "./live.js";

const form = get<HTMLFormElement>("#package-form");
const field = get<HTMLInputElement>("#package-name");
const button = get<HTMLButtonElement>("#package-form button");
const answer = get("#package-answer");
const EXAMPLES = ["@stellar/stellar-sdk", "@nx/devkit", "viem"];
/** Maintainers named in full. */
const NAMES = 8;
/** The rule judges no package with fewer, see packages/core/src/coverage.ts. */
const MIN_RELEASES = 10;

const describeBuilder = (builtBy: PackageReport["builtBy"]) => {
  if (!builtBy) return say("npm does not say");
  const { url, number } = builtBy;
  const place = url.replace("https://", "");
  return number ? say("{place}, GitHub's number {number}", { place, number: String(number) }) : place;
};

const percent = (share: number) => (Math.floor(share * 1_000) / 1_000).toLocaleString(locale(), {
  style: "percent",
  maximumFractionDigits: 1,
});

/** Whether the rule fits this package, and why. */
function judge({ recorded, rule }: PackageReport): Text {
  const { releases, falseAlarms, offered, rate } = rule;
  if (offered) {
    const alarms = falseAlarms.length;
    if (alarms === 0) {
      return say("Fusebell can watch it. On its last {releases} releases it would have raised no false alarm.", { releases });
    }
    return alarms === 1
      ? say("Fusebell can watch it. On its last {releases} releases it would have raised 1 false alarm.", { releases })
      : say("Fusebell can watch it. On its last {releases} releases it would have raised {alarms} false alarms.", { releases, alarms });
  }
  if (recorded === 0) {
    return say("Fusebell cannot watch it from outside: no release has a record, so a missing one says nothing.");
  }
  if (releases < MIN_RELEASES) {
    return say("Fusebell cannot watch it from outside yet: that needs {needed} releases since the first record, and there are {releases}.", {
      needed: MIN_RELEASES,
      releases,
    });
  }
  return say("Fusebell cannot watch it from outside: only {rate} of its last {releases} releases have a record, and that needs {needed}.", {
    rate: () => percent(rate),
    releases,
    needed: () => percent(0.9),
  });
}

function nameMaintainers(maintainers: string[]): Text {
  const names = maintainers.slice(0, NAMES).join(", ");
  const more = maintainers.length - NAMES;
  const count = maintainers.length;
  if (more > 0) return say("{count} accounts: {names} and {more} more", { count, names, more });
  return count === 1 ? say("1 account: {names}", { names }) : say("{count} accounts: {names}", { count, names });
}

function render(report: PackageReport): void {
  const { name, version, signed, maintainers, stable, recorded, rule } = report;
  const covered = stable && recorded / stable;
  const share = make("i");
  share.style.width = `${covered * 100}%`;
  answer.replaceChildren(
    make("h4", {}, `${name} ${version}`),
    make(
      "p",
      { className: "covered" },
      make("b", {}, follow(() => percent(covered))),
      " ",
      make("span", {}, say("of its releases have a signed publish record")),
    ),
    make("div", { className: `meter ${rule.offered ? "good" : ""}`, ariaHidden: "true" }, share),
    make("p", {}, judge(report)),
    facts([
      ["Can publish", nameMaintainers(maintainers)],
      ["npm's signature", signed ? say("Valid") : say("Not valid or missing")],
      ["Built by", describeBuilder(report.builtBy)],
      ["Publish records", say("{recorded} of {stable} stable releases", { recorded, stable })],
    ]),
  );
}

/** Tells a wrong name apart from an npm that does not answer. */
function describeFailure(error: unknown): string {
  if (error instanceof Problem) return explain(error);
  const { status, message } = error as { status?: number; message: string };
  if (status === 404) return t("npm has no package with this name. Check the spelling.");
  if (message.startsWith("Not a valid package")) return t("Not a valid package name.");
  return t("npm does not answer right now. Try again in a minute.");
}

/** Only the answer to the latest question counts. */
let question = 0;

async function check(): Promise<void> {
  const own = ++question;
  button.disabled = true;
  answer.replaceChildren(make("p", { className: "fine" }, say("Reading npm's public data")));
  try {
    const { inspectPackage } = await import("./live.js");
    const report = await inspectPackage(field.value);
    if (own === question) render(report);
  } catch (error) {
    if (own !== question) return;
    answer.replaceChildren(make("p", { className: "problem" }, follow(() => describeFailure(error))));
  } finally {
    if (own === question) button.disabled = false;
  }
}

const METHOD = "https://github.com/taqume/fusebell/blob/main/docs/EVIDENCE.md#packages-built-on-stellar";

function showMeasurement(): void {
  const { packages, withoutRecord, measuredAt } = measured;
  const day = () =>
    new Date(measuredAt).toLocaleDateString(locale(), { dateStyle: "long", timeZone: "UTC" });
  get("#measured").append(
    say("{without} of {packages} npm packages built on Stellar's SDK have no signed publish record on their latest release.", {
      without: withoutRecord,
      packages,
    }),
    " ",
    make("a", { href: METHOD, target: "_blank", rel: "noreferrer" }, say("Measured on {day}", { day })),
  );
}

export function startLookup(): void {
  showMeasurement();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void check();
  });
  get("#examples").append(
    ...EXAMPLES.map((name) => {
      const example = make("button", { type: "button" }, name);
      example.addEventListener("click", () => {
        field.value = name;
        void check();
      });
      return example;
    }),
  );
  // The answer would push a phone's page away, or need an empty screen for it. There a visitor asks.
  if (phone.matches) return;
  const seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      if (question === 0) void check();
    },
    { threshold: 0.6 },
  );
  seen.observe(form);
}
