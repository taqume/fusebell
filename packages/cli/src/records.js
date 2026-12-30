import {
  CALL_OPTIONS,
  WITHDRAWAL_NOTICE,
  WITHDRAWAL_TIME,
  readHeartbeat,
  readRecord,
  registry,
  sendCall,
} from "#core";
import { connect, folderStore, tick } from "#watcher";
import { choosePackage, loadKey, network, readProject, server } from "./project.js";
import { depositCommand, explain, missingFunds, packageArguments, propose } from "./team.js";
import { clean, formatAmount, parseAmount, print, toJson, transactionLink } from "./text.js";

const EVIDENCE_FOLDER = ".fusebell/evidence";
const ROUND_SECONDS = 10;

export async function status() {
  const project = readProject();
  for (const chosen of project.packages) {
    const ref = { name: chosen.name, owner: project.team };
    print(...describeRecord(chosen, await readRecord(server, project.registry, ref)));
  }
  for (const watcher of project.watchers) {
    const beat = await readHeartbeat(server, watcher);
    const age = beat && Math.round((Date.now() - beat.at) / 1_000);
    print(`watcher ${watcher}`, beat ? `  ${beat.status}, ${age} seconds ago` : "  no sign of life");
  }
}

const isoTime = (seconds) => new Date(seconds * 1_000).toISOString();

export function describeRecord({ name, rule }, record) {
  if (!record) return [name, "  no record on Stellar yet"];
  const { window, repository, open, pending, count, pot, fee, extraKeys, extraLogs, retired, leaving } =
    record;
  const state = open ? "INCIDENT OPEN" : pending ? `${pending} open claim(s)` : "quiet";
  const dependency = `dependency, built by GitHub repository ${repository}, ${window} seconds to show it`;
  const from = leaving + WITHDRAWAL_NOTICE;
  const withdrawal = leaving && `from ${isoTime(from)} until ${isoTime(from + WITHDRAWAL_TIME)}`;
  return [
    name,
    `  rule        ${rule === "own" ? "own package" : dependency}`,
    `  state       ${state}, ${count} incident(s) so far`,
    `  bounty      ${formatAmount(pot)} XLM, pays ${formatAmount(fee)} XLM per incident`,
    ...(leaving ? [`  leaving     announced ${isoTime(leaving)}, withdrawal ${withdrawal}`] : []),
    ...(retired ? ["  ! the owner ended this rule, it takes no new claims"] : []),
    // Its holder can report to themselves, so hunters should know.
    ...(extraKeys.length ? [`  ! the team added ${extraKeys.length} signing key(s)`] : []),
    // Its holder can cancel a true claim.
    ...(extraLogs.length ? [`  ! the owner added ${extraLogs.length} certificate log(s)`] : []),
  ];
}

/** Runs the watcher in this terminal, every ten seconds or once. */
export async function watch({ once, json }) {
  const project = readProject();
  const hunter = loadKey();
  const config = {
    chain: connect({ network, registry: project.registry, hunter }),
    packages: project.packages.map(({ name }) => ({ name, owner: project.team })),
    evidence: folderStore(EVIDENCE_FOLDER),
    memory: new Map(),
  };
  if (!json) {
    print(`Watching ${project.packages.length} package(s) as ${hunter.publicKey()}`);
  }
  const known = new Map();
  for (;;) {
    const result = await tick(config);
    if (json) console.log(toJson(result));
    else report(result, known);
    if (once) {
      process.exitCode = result.status === "ok" ? 0 : 1;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, ROUND_SECONDS * 1_000));
  }
}

/** Prints only what changed since the last round. */
function report({ at, findings, problems }, known) {
  const say = (key, text) => {
    if (known.get(key) === text) return;
    known.set(key, text);
    print(`${at}  ${text}`);
  };
  for (const { name, version, state, hash, secondsAfterPublication: seconds } of findings) {
    const reaction = seconds === undefined ? "" : ` ${seconds} s after publication`;
    const link = hash ? `  ${transactionLink(hash)}` : "";
    say(`${name}@${version}`, `${name}@${version} ${state}${reaction}${link}`);
  }
  say("health", problems.length ? `degraded: ${problems.map(clean).join("; ")}` : "ok");
}

/** Sends a call that needs no second signature and returns the link to its transaction. */
async function callAlone({ registry: contractId }, key, method, args) {
  const publicKey = key.publicKey();
  const client = new registry.Client({ contractId, ...network, server, publicKey });
  const call = await client[method](args, CALL_OPTIONS);
  if (call.simulation.error) throw new Error(explain(call.simulation, contractId));
  const { succeeded, hash } = await sendCall(server, call, key);
  if (!succeeded) throw new Error(`The transaction failed: ${transactionLink(hash)}`);
  return transactionLink(hash);
}

/** One listed guard is enough. */
export async function panic(name) {
  const project = readProject();
  const guard = loadKey();
  const record = packageArguments(project, choosePackage(project, name));
  const link = await callAlone(project, guard, "panic", { ...record, guard: guard.publicKey() });
  print(`Subscribed accounts are locked: ${link}`);
}

/** Fetches a bounty that could not be paid when it was won. */
export async function collect() {
  const hunter = loadKey();
  const link = await callAlone(readProject(), hunter, "collect", { hunter: hunter.publicKey() });
  print(`Your bounty is paid: ${link}`);
}

/** `clear`, `leave` and `withdraw`: team calls without further arguments. */
export async function teamCall(method, name) {
  const project = readProject();
  await propose(project, method, packageArguments(project, choosePackage(project, name)));
}

export async function fund(amount, name) {
  const project = readProject();
  const units = parseAmount(amount);
  const chosen = choosePackage(project, name);
  const missing = await missingFunds(project.team, units);
  if (missing) {
    throw new Error(
      `The team's account lacks ${formatAmount(missing)} XLM for this. Any member can send it:\n` +
        depositCommand(project.team, missing),
    );
  }
  await propose(project, "fund", { ...packageArguments(project, chosen), amount: units });
}

export async function guards(addresses, name) {
  const project = readProject();
  const chosen = choosePackage(project, name);
  await propose(project, "guards", { ...packageArguments(project, chosen), list: addresses });
}
