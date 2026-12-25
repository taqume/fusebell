import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  assessDependencyRule,
  buildBaseline,
  getPackage,
  guardVersion,
  readRecord,
  utf8,
  waitForRelease,
} from "#core";
import { StrKey } from "#stellar";
import { DEFAULT_REGISTRY, PROJECT_FILE, loadKey, readProject, server, writeProject } from "./project.js";
import { createTeam, depositCommand, getLatestBuild, missingFunds, packageArguments, propose } from "./team.js";
import { formatAmount, parseAmount, print } from "./text.js";

const WORKFLOW = ".github/workflows/fusebell.yml";
const CHALLENGE_WINDOW = 1_800n;
const DEFAULT_BOUNTY = "50";

const { version: VERSION } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

/** Names one exact version: this job must not run a release of ours that nobody looked at. */
const WORKFLOW_TEXT = `name: Fusebell gate
on: [push, pull_request]
permissions:
  contents: read
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 24
      # Before npm ci: a poisoned dependency must not get to run its install script.
      - run: npx --yes fusebell@${VERSION} gate
`;

/**
 * Sets a project up, then registers its packages. Every registration needs two members, and the
 * team's account can prepare only one at a time. Running `init` again continues with the next.
 */
export async function init(options) {
  if (!existsSync(PROJECT_FILE)) await createProject(options);
  await registerNext(readProject(), parseAmount(options.bounty ?? DEFAULT_BOUNTY));
}

async function createProject(options) {
  const key = loadKey();
  const answers = await ask(options);
  const packages = [];
  for (const name of answers.own) packages.push({ name, rule: "own" });
  for (const name of answers.dependency) {
    const { offered, releases, rate, falseAlarms } = assessDependencyRule(await getPackage(name));
    print(
      `${name}: ${Math.floor(rate * 100)}% of ${releases} recent releases have a publish record, ` +
        `the rule would have raised ${falseAlarms.length} false alarm(s)`,
    );
    if (offered) packages.push({ name, rule: "dependency" });
    else print("  Not added: a missing record says too little about this package");
  }
  if (packages.length === 0) throw new Error("No package to protect");

  const members = [...new Set([key.publicKey(), ...answers.members])];
  if (members.length !== 3 || !members.every((m) => StrKey.isValidEd25519PublicKey(m))) {
    throw new Error("A team has three different members: you and two more G... addresses");
  }
  if (!StrKey.isValidContract(answers.registry)) throw new Error("The registry address is wrong");
  print("Creating the team's account. Two of its three members have to sign everything it does.");
  const team = await createTeam(key, members);
  writeProject({ registry: answers.registry, team, packages, watchers: [], exceptions: [] });
  if (!existsSync(WORKFLOW)) {
    mkdirSync(join(WORKFLOW, ".."), { recursive: true });
    writeFileSync(WORKFLOW, WORKFLOW_TEXT);
  }
  print(`Team ${team}`, `Wrote ${PROJECT_FILE} and ${WORKFLOW}. Commit both.`, "");
}

/** Takes the answers from options, and asks only for the missing ones. */
async function ask(options) {
  const list = (text) => text.split(/[\s,]+/).filter(Boolean);
  const questions = {
    own: "Packages your team publishes (empty for none): ",
    dependency: "Dependencies to watch (empty for none): ",
    members: "Stellar addresses of the two other members: ",
  };
  const answers = {};
  let terminal;
  try {
    for (const [name, question] of Object.entries(questions)) {
      if (options[name] === undefined && process.stdin.isTTY) {
        terminal ??= createInterface({ input: process.stdin, output: process.stdout });
      }
      answers[name] = options[name] ?? (await terminal?.question(question)) ?? "";
    }
  } finally {
    terminal?.close();
  }
  const { own, dependency, members } = answers;
  return {
    own: list(own),
    dependency: list(dependency),
    members: list(members),
    registry: options.registry ?? DEFAULT_REGISTRY,
  };
}

async function registerNext(project, fee) {
  /** What the bounties lack for one incident of every package. */
  let unfunded = 0n;
  for (const chosen of project.packages) {
    const { name, rule } = chosen;
    const record = await readRecord(server, project.registry, { name, owner: project.team });
    if (record) {
      if (record.pot < record.fee) unfunded += record.fee - record.pot;
      continue;
    }
    print(`Registering ${name}, ${formatAmount(fee)} XLM per incident`);
    if (rule === "own") await claim(project, chosen, fee);
    else await watchDependency(project, chosen, fee);
    print("", "Then run: fusebell init    to continue");
    return;
  }
  print(
    "Every package is registered.",
    "  fusebell fund <amount> <package>    pay into a bounty",
    "  fusebell guards <package> <G...>    name people who may raise panic alone",
    "  fusebell watch                      start your own watcher",
  );
  if (!unfunded) return;
  const missing = await missingFunds(project.team, unfunded);
  print("", `One incident of every package takes ${formatAmount(unfunded)} XLM more than the bounties hold.`);
  if (missing) {
    print(
      `The team's account lacks ${formatAmount(missing)} XLM to pay that in. Any member can send it:`,
      ...depositCommand(project.team, missing).split("\n"),
    );
  }
}

/** One published version links the package to the team's account. Only npm can sign it. */
async function claim(project, { name }, fee) {
  const version = guardVersion(project.team);
  const listed = await getPackage(name, { fresh: true }).catch(() => null);
  if (!listed?.releases.some((release) => release.version === version)) {
    const folder = join(".fusebell", `guard-${name.replace(/[@/]/g, "")}`);
    mkdirSync(folder, { recursive: true });
    const manifest = {
      name,
      version,
      description: "Links this package to its team on Stellar. Contains no code.",
    };
    writeFileSync(join(folder, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    print(
      "Prove that the package is yours. Publish one empty version from another terminal:",
      `  npm publish ./${folder} --tag guard --access public`,
      "Waiting until npm shows it, up to ten minutes ...",
    );
  }
  const release = await waitForRelease(name, version, { timeoutMs: 600_000 });
  // Read again: the baseline has to hold every version npm shows now.
  const { allVersions } = await getPackage(name, { fresh: true });
  const [signature] = release.signatures;
  if (!release.integrity || !signature) throw new Error("npm did not sign this version yet");
  await propose(project, "claim", {
    name: utf8(name),
    version: utf8(version),
    integrity: utf8(release.integrity),
    signature: signature.raw,
    baseline: buildBaseline(allVersions),
    fee,
  });
}

async function watchDependency(project, chosen, fee) {
  const { allVersions, releases } = await getPackage(chosen.name, { fresh: true });
  const { id, build } = await getLatestBuild(releases);
  print(
    `${id} was built by ${build.repositoryUrl}, GitHub's number ${build.repository}.`,
    "Every new release has to come from there.",
  );
  await propose(project, "watch", {
    ...packageArguments(project, chosen),
    repository: utf8(build.repository),
    baseline: buildBaseline(allVersions),
    fee,
    window: CHALLENGE_WINDOW,
  });
}
