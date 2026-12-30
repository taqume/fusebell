import {
  CALL_OPTIONS,
  WITHDRAWAL_NOTICE,
  WITHDRAWAL_TIME,
  readHeartbeat,
  readRecord,
  registry,
  sendCall,
  utf8,
} from "#core";
import { connect, folderStore, tick } from "#watcher";
import { checkClear, checkKey, checkRetirement, checkRevocation, findNewKeys } from "./checks.js";
import { choosePackage, loadKey, network, readProject, server } from "./project.js";
import { depositCommand, explain, missingFunds, packageArguments, propose } from "./team.js";
import { clean, formatAmount, parseAmount, print, toJson, transactionLink } from "./text.js";

const EVIDENCE_FOLDER = ".fusebell/evidence";
const ROUND_SECONDS = 10;

/** Exits with 1 while an incident is open. */
export async function status({ json } = {}) {
  const project = readProject();
  const packages = await Promise.all(
    project.packages.map(async (chosen) => {
      const ref = { name: chosen.name, owner: project.team };
      return { chosen, record: await readRecord(server, project.registry, ref) };
    }),
  );
  const watchers = await Promise.all(
    project.watchers.map(async (address) => ({ address, beat: await readHeartbeat(server, address) })),
  );
  if (packages.some(({ record }) => record?.open)) process.exitCode = 1;
  if (json) return void console.log(toJson(summarise(packages, watchers), 2));
  for (const { chosen, record } of packages) print(...describeRecord(chosen, record));
  for (const { address, beat } of watchers) {
    const age = beat && Math.round((Date.now() - beat.at) / 1_000);
    print(`watcher ${address}`, beat ? `  ${beat.status}, ${age} seconds ago` : "  no sign of life");
  }
}

/** The output of `status --json`. Amounts are XLM, as text. */
export const summarise = (packages, watchers) => ({
  packages: packages.map(({ chosen: { name, rule }, record }) => ({
    name,
    rule,
    registered: Boolean(record),
    ...(record && {
      open: record.open,
      incidents: record.count,
      pendingClaims: record.pending,
      bounty: formatAmount(record.pot),
      perIncident: formatAmount(record.fee),
      leaving: record.leaving && isoTime(record.leaving),
      retired: record.retired,
      addedKeys: record.extraKeys.length,
      addedLogs: record.extraLogs.length,
    }),
  })),
  watchers: watchers.map(({ address, beat }) => ({
    address,
    status: beat?.status ?? null,
    at: beat?.at.toISOString() ?? null,
  })),
});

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

/** `leave` and `withdraw`: team calls without further arguments or checks. */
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

/** The calls below show the same lines to the member who prepares them and to the one who signs. */

export async function clear(name) {
  const project = readProject();
  const chosen = choosePackage(project, name);
  print(...(await checkClear(project, chosen.name)), "");
  await propose(project, "clear", packageArguments(project, chosen));
}

/** Ends the rule for a dependency. */
export async function retire(name) {
  const project = readProject();
  const chosen = choosePackage(project, name);
  print(...(await checkRetirement(project, chosen.name)), "");
  await propose(project, "retire", packageArguments(project, chosen));
}

/** Takes the approval of one version back. */
export async function revoke(version, name) {
  const project = readProject();
  const chosen = choosePackage(project, name);
  print(...(await checkRevocation(project, chosen.name, version)), "");
  await propose(project, "revoke", { ...packageArguments(project, chosen), version: utf8(version) });
}

/** Adds the key that npm signs with now, after npm changed it. */
export async function addKey(name) {
  const project = readProject();
  const chosen = choosePackage(project, name);
  const [found, ...others] = await findNewKeys(project, chosen.name);
  if (!found) {
    print(`The record of ${chosen.name} knows every key that npm signs with`);
    return;
  }
  print(...(await checkKey(found.point)));
  if (others.length) print("npm lists another new key. Run this again once the first one is added.");
  print("");
  await propose(project, "add_key", { ...packageArguments(project, chosen), key: found.point });
}
