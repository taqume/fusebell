import { facts, get, make } from "./dom.js";
import type { PackageReport } from "./live.js";

const form = get<HTMLFormElement>("#package-form");
const field = get<HTMLInputElement>("#package-name");
const button = get<HTMLButtonElement>("#package-form button");
const answer = get("#package-answer");
/** Maintainers named in full. */
const NAMES = 8;
/** The rule judges no package with fewer, see packages/core/src/coverage.ts. */
const MIN_RELEASES = 10;

const percent = (share: number) => `${Math.floor(share * 1_000) / 10}%`;

function render(report: PackageReport): void {
  const { name, version, signed, maintainers, stable, recorded, rule } = report;
  const { releases, falseAlarms, offered } = rule;
  const more = maintainers.length - NAMES;
  const judgement = offered
    ? `Fusebell offers its dependency rule here. On the last ${releases} releases it would have raised ${falseAlarms.length} false alarm(s).`
    : `Fusebell does not offer its dependency rule here: ${
        recorded === 0
          ? "no stable release has a publish record, so a missing one says nothing."
          : releases < MIN_RELEASES
            ? `it asks for ${MIN_RELEASES} stable releases since the first publish record, and there are ${releases}.`
            : `only ${percent(rule.rate)} of the last ${releases} releases have a publish record, and it asks for 90%.`
      }`;
  answer.replaceChildren(
    make("h3", {}, `${name} ${version}`),
    make("p", {}, judgement),
    facts([
      [
        "Can publish",
        `${maintainers.length} account(s): ${maintainers.slice(0, NAMES).join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
      ],
      ["npm's signature", signed ? "Valid" : "Not valid or missing"],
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

export function startLookup(): void {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    answer.replaceChildren(make("p", { className: "fine" }, "Reading npm's public data"));
    try {
      const { inspectPackage } = await import("./live.js");
      render(await inspectPackage(field.value));
    } catch (error) {
      answer.replaceChildren(make("p", { className: "problem" }, describeFailure(error)));
    } finally {
      button.disabled = false;
    }
  });
}
