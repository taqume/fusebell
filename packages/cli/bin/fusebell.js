#!/usr/bin/env node
import { parseArgs } from "node:util";
import { clean } from "../src/text.js";

const USAGE = `Usage: fusebell <command>

  check <package>[@version] [--json]   who can publish, npm's signature, publish records

Set up
  init                    choose packages, create the team's account, register
  fund <amount> [package] pay XLM into a bounty, for example: fund 100
  guards <package> <G...> name up to five people who may raise panic alone

Release
  pack                    build the exact file to publish
  approve <file.tgz>      rebuild it from source, show the changes, sign the approval
  sign <file> [--yes]     second member: show, sign and send a prepared transaction
  gate [file.tgz]         stop on dependencies that are young, reported or not approved by their
                          registered team, or on a file without approval. Works in any project
  stage [stage-id]        compare the version that waits on npm with the approved file
  accept <package@version>  let one young dependency through, needs two members

Watch
  watch [--once] [--json] find and prove unauthorised releases
  status                  incidents, bounties and watchers
  collect                 fetch your bounty if it could not be paid when you won it
  panic [package]         lock subscribed accounts at once
  clear [package]         close an incident

Leave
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

/** Name, number of arguments it takes at least and at most, and what it runs. */
const COMMANDS = {
  check: [1, 1, async ([spec], { json }) => (await import("../src/check.js")).check(spec, json)],
  init: [0, 0, async (_, options) => (await import("../src/init.js")).init(options)],
  pack: [0, 0, async () => (await import("../src/release.js")).pack()],
  approve: [1, 1, async ([file], options) => (await import("../src/release.js")).approve(file, options)],
  sign: [1, 1, async ([file], options) => (await import("../src/team.js")).signFile(file, options)],
  gate: [0, 1, async ([file]) => (await import("../src/gate.js")).gate(file)],
  stage: [0, 1, async ([id]) => (await import("../src/stage.js")).stage(id)],
  accept: [1, 1, async ([id]) => (await import("../src/gate.js")).accept(id)],
  watch: [0, 0, async (_, options) => (await import("../src/records.js")).watch(options)],
  status: [0, 0, async () => (await import("../src/records.js")).status()],
  collect: [0, 0, async () => (await import("../src/records.js")).collect()],
  panic: [0, 1, async ([name]) => (await import("../src/records.js")).panic(name)],
  fund: [1, 2, async ([amount, name]) => (await import("../src/records.js")).fund(amount, name)],
  guards: [
    2,
    6,
    async ([name, ...list]) => (await import("../src/records.js")).guards(list, name),
  ],
  ...Object.fromEntries(
    ["clear", "leave", "withdraw"].map((method) => [
      method,
      [0, 1, async ([name]) => (await import("../src/records.js")).teamCall(method, name)],
    ]),
  ),
};

try {
  const { values, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true });
  const [name, ...args] = positionals;
  const [least, most, command] = (Object.hasOwn(COMMANDS, name ?? "") && COMMANDS[name]) || [];
  if (values.help) {
    console.log(USAGE);
  } else if (!command || args.length < least || args.length > most) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    await command(args, values);
  }
} catch (error) {
  // Keep our own line breaks, but nothing else that could drive a terminal.
  console.error(String(error.message).split("\n").map(clean).join("\n"));
  process.exitCode = 2;
}
