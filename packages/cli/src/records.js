import { CALL_OPTIONS, readHeartbeat, readRecord, registry, sendCall } from "#core";
import { connect, folderStore, tick } from "#watcher";
import { choosePackage, loadKey, network, readProject, server } from "./project.js";
import { explain, packageArguments, propose } from "./team.js";
import { clean, formatAmount, parseAmount, print, toJson, transactionLink } from "./text.js";

const EVIDENCE_FOLDER = ".fusebell/evidence";
const ROUND_SECONDS = 10;

export async function status() {
  const project = readProject();
  for (const { name, rule } of project.packages) {
    const record = await readRecord(server, project.registry, { name, owner: project.team });
    if (!record) {
      print(name, "  no record on Stellar yet");
      continue;
    }
    const { open, pending, count, pot, fee, extraKeys } = record;
    const state = open ? "INCIDENT OPEN" : pending ? `${pending} open claim(s)` : "quiet";
    print(
      name,
      `  rule        ${rule === "own" ? "own package" : "dependency"}`,
      `  state       ${state}, ${count} incident(s) so far`,
      `  bounty      ${formatAmount(pot)}, pays ${formatAmount(fee)} per incident`,
      // Its holder can report to themselves, so hunters should know.
      ...(extraKeys.length ? [`  ! the team added ${extraKeys.length} signing key(s)`] : []),
    );
  }
  for (const watcher of project.watchers) {
    const beat = await readHeartbeat(server, watcher);
    const age = beat && Math.round((Date.now() - beat.at) / 1_000);
    print(`watcher ${watcher}`, beat ? `  ${beat.status}, ${age} s ago` : "  no sign of life");
  }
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

/** One listed guard is enough, so this call does not wait for a second signature. */
export async function panic(name) {
  const project = readProject();
  const guard = loadKey();
  const client = new registry.Client({
    contractId: project.registry,
    ...network,
    server,
    publicKey: guard.publicKey(),
  });
  const record = packageArguments(project, choosePackage(project, name));
  const call = await client.panic({ ...record, guard: guard.publicKey() }, CALL_OPTIONS);
  if (call.simulation.error) throw new Error(explain(call.simulation.error));
  const { succeeded, hash } = await sendCall(server, call, guard);
  if (!succeeded) throw new Error(`The transaction failed: ${transactionLink(hash)}`);
  print(`Subscribed accounts are locked: ${transactionLink(hash)}`);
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
  await propose(project, "fund", { ...packageArguments(project, chosen), amount: units });
}

export async function guards(addresses, name) {
  const project = readProject();
  const chosen = choosePackage(project, name);
  await propose(project, "guards", { ...packageArguments(project, chosen), list: addresses });
}
