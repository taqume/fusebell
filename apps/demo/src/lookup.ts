import measured from "../../../docs/measurements/stellar-packages.json";
import { count, facts, get, make } from "./dom.js";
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

const describeBuilder = (builtBy: PackageReport["builtBy"]) =>
  builtBy
    ? `${builtBy.url.replace("https://", "")}${builtBy.number ? `, GitHub's number ${builtBy.number}` : ""}`
    : "npm does not say";

const percent = (share: number) => `${Math.floor(share * 1_000) / 10}%`;

function render(report: PackageReport): void {
  const { name, version, signed, maintainers, stable, recorded, rule } = report;
  const { releases, falseAlarms, offered } = rule;
  const more = maintainers.length - NAMES;
  const judgement = offered
    ? `Fusebell offers its dependency rule here. On the last ${releases} releases it would have raised ${count(falseAlarms.length, "false alarm")}.`
    : `Fusebell does not offer its dependency rule here: ${
        recorded === 0
          ? "no stable release has a publish record, so a missing one says nothing."
          : releases < MIN_RELEASES
            ? `it asks for ${MIN_RELEASES} stable releases since the first publish record, and there are ${releases}.`
            : `only ${percent(rule.rate)} of the last ${releases} releases have a publish record, and it asks for 90%.`
      }`;
  const share = make("i");
  share.style.width = percent(stable && recorded / stable);
  answer.replaceChildren(
    make("h3", {}, `${name} ${version}`),
    make("div", { className: `meter ${offered ? "good" : ""}`, ariaHidden: "true" }, share),
    make("p", {}, judgement),
    facts([
      [
        "Can publish",
        `${count(maintainers.length, "account")}: ${maintainers.slice(0, NAMES).join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
      ],
      ["npm's signature", signed ? "Valid" : "Not valid or missing"],
      ["This release was built by", describeBuilder(report.builtBy)],
      ["Publish records", `${recorded} of ${stable} stable releases (${percent(stable && recorded / stable)})`],
      ["False alarms", falseAlarms.length ? falseAlarms.slice(-NAMES).join(", ") : "None"],
    ]),
  );
}

/** Tells a wrong name apart from an npm that does not answer. */
function describeFailure(error: unknown): string {
  const { status, message } = error as { status?: number; message: string };
  if (status === 404) return "npm has no package with this name. Check the spelling.";
  if (/^(Not a valid package|npm does not list)/.test(message)) return message;
  return "npm does not answer right now. Try again in a minute.";
}

/** Only the answer to the latest question counts. */
let question = 0;

async function check(): Promise<void> {
  const own = ++question;
  button.disabled = true;
  answer.replaceChildren(make("p", { className: "fine" }, "Reading npm's public data"));
  try {
    const { inspectPackage } = await import("./live.js");
    const report = await inspectPackage(field.value);
    if (own === question) render(report);
  } catch (error) {
    if (own !== question) return;
    answer.replaceChildren(make("p", { className: "problem" }, describeFailure(error)));
  } finally {
    if (own === question) button.disabled = false;
  }
}

const METHOD = "https://github.com/taqume/fusebell/blob/main/docs/EVIDENCE.md#packages-built-on-stellar";

function showMeasurement(): void {
  const { packages, withoutRecord, measuredAt } = measured;
  const day = new Date(measuredAt).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });
  get("#measured").append(
    `${withoutRecord} of ${packages} npm packages built on Stellar's SDK have no signed publish record on their latest release. Check yours. `,
    make("a", { href: METHOD, target: "_blank", rel: "noreferrer" }, `Measured on ${day}`),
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
