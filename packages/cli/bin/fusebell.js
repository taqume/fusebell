#!/usr/bin/env node
import { parseArgs } from "node:util";
import { clean } from "../src/text.js";

const USAGE = `Usage: fusebell <command>

  check <package>[@version] [--json]   who can publish, npm's signature, publish records

Set up
  init                    choose packages, create the team's account, register. Run it again with
                          --own or --dependency <package> to add one
  fund <amount> [package] pay XLM into a bounty, for example: fund 100
  guards <package> <G...> name up to five people who may raise panic alone

Release
  pack                    build the exact file to publish
  approve <file.tgz>      rebuild it from source, show the changes, sign the approval
  sign <file> [--yes]     second member: show, sign and send a prepared transaction
  gate [file.tgz]         stop on dependencies that are young, reported or not approved by their
                          registered team, or on a file without approval. Works in any project
  revoke <version> [package]  take an approval back, before npm publishes that version
  stage [stage-id]        compare the version that waits on npm with the approved file
  accept <package@version>  let one young dependency through, needs two members

Watch
  watch [--once] [--json] find and prove unauthorised releases
  status [--json]         incidents, bounties and watchers. Exits with 1 while an incident is open
  collect                 fetch your bounty if it could not be paid when you won it
  panic [package]         lock subscribed accounts at once
  clear [package]         close an incident, after a look at what nobody has reported yet
  add-key [package]       follow npm to a new signing key, counts after seven days

For wallets
  verifier <host>         create the contract that checks passkeys of your own site

Leave
  retire [package]        end the rule for a dependency for good, bounty and open claims stay
  leave [package]         announce that the bounty will be withdrawn in seven days
  withdraw [package]      take the bounty back

--yes answers the questions of approve and sign, for scripts.
Your key comes from FUSEBELL_IDENTITY (a Stellar CLI identity) or FUSEBELL_SECRET.
Everything runs on Stellar testnet.

Exit codes: 0 fine, 1 the answer is no, 2 the command could not run`;

const text = { type: "string" };
const flag = { type: "boolean" };
const OPTIONS = {
  json: flag,
  once: flag,
  yes: flag,
  help: { ...flag, short: "h" },
  own: text,
  dependency: text,
  members: text,
  registry: text,
  bounty: text,
};

const check = () => import("../src/check.js");
const gate = () => import("../src/gate.js");
const records = () => import("../src/records.js");
const release = () => import("../src/release.js");

/** Number of arguments at least and at most, what it runs, and the options it takes. */
const COMMANDS = {
  check: [1, 1, async ([spec], { json }) => (await check()).check(spec, json), "json"],
  init: [
    0,
    0,
    async (_, options) => (await import("../src/init.js")).init(options),
    ...["own", "dependency", "members", "registry", "bounty"],
  ],
  pack: [0, 0, async () => (await release()).pack()],
  approve: [1, 1, async ([file], options) => (await release()).approve(file, options), "yes"],
  sign: [1, 1, async ([file], options) => (await import("../src/team.js")).signFile(file, options), "yes"],
  gate: [0, 1, async ([file]) => (await gate()).gate(file)],
  stage: [0, 1, async ([id]) => (await import("../src/stage.js")).stage(id)],
  accept: [1, 1, async ([id]) => (await gate()).accept(id)],
  watch: [0, 0, async (_, options) => (await records()).watch(options), "once", "json"],
  status: [0, 0, async (_, options) => (await records()).status(options), "json"],
  collect: [0, 0, async () => (await records()).collect()],
  panic: [0, 1, async ([name]) => (await records()).panic(name)],
  fund: [1, 2, async ([amount, name]) => (await records()).fund(amount, name)],
  guards: [2, 6, async ([name, ...list]) => (await records()).guards(list, name)],
  clear: [0, 1, async ([name]) => (await records()).clear(name)],
  revoke: [1, 2, async ([version, name]) => (await records()).revoke(version, name)],
  retire: [0, 1, async ([name]) => (await records()).retire(name)],
  verifier: [1, 1, async ([host]) => (await import("../src/verifier.js")).createVerifier(host)],
  "add-key": [0, 1, async ([name]) => (await records()).addKey(name)],
  leave: [0, 1, async ([name]) => (await records()).teamCall("leave", name)],
  withdraw: [0, 1, async ([name]) => (await records()).teamCall("withdraw", name)],
};

try {
  const { values, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true });
  const [name, ...args] = positionals;
  const [least, most, command, ...allowed] = (Object.hasOwn(COMMANDS, name ?? "") && COMMANDS[name]) || [];
  const unused = Object.keys(values).find((option) => !allowed.includes(option));
  if (values.help) {
    console.log(USAGE);
  } else if (!command || args.length < least || args.length > most) {
    console.error(USAGE);
    process.exitCode = 2;
  } else if (unused) {
    console.error(`fusebell ${name} does not take --${unused}`);
    process.exitCode = 2;
  } else {
    await command(args, values);
  }
} catch (error) {
  // Keep our own line breaks, but nothing else that could drive a terminal.
  console.error(String(error.message).split("\n").map(clean).join("\n"));
  process.exitCode = 2;
}
