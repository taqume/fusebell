#!/usr/bin/env node
/**
 * Plays `npm` for the tests of `fusebell stage`, with the versions that wait in `FAKE_STAGE`. The
 * fields and errors are those of npm 12.2.3. Every call is written down, and nothing else is allowed.
 */
import { appendFileSync, copyFileSync } from "node:fs";

const { log, version = "11.15.0", items = [], loggedOut, file } = JSON.parse(process.env.FAKE_STAGE);
const [, , ...args] = process.argv;
appendFileSync(log, `${JSON.stringify({ args, secret: "FUSEBELL_SECRET" in process.env })}\n`);

const answer = (value) => console.log(JSON.stringify(value, null, 2));
function fail(code, summary) {
  console.error(`npm error code ${code}\nnpm error ${summary}`);
  answer({ error: { code, summary, detail: "" } });
  process.exit(1);
}

const [command, subcommand, subject] = args;
if (command === "--version") {
  console.log(version);
} else if (command !== "stage" || !["list", "view", "download"].includes(subcommand)) {
  fail("EUSAGE", `Unexpected call: npm ${args.join(" ")}`);
} else if (loggedOut) {
  fail("E401", "401 Unauthorized - GET https://registry.npmjs.org/-/stage - Unauthorized");
} else if (subcommand === "list") {
  answer(items.filter(({ packageName }) => packageName === subject));
} else {
  const item = items.find(({ id }) => id === subject);
  if (!item) fail("E404", `Not Found - GET https://registry.npmjs.org/-/stage/${subject}`);
  if (subcommand === "view") answer(item);
  else copyFileSync(file, `${item.packageName}-${item.version}-${item.id}.tgz`);
}
