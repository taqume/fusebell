/** The GitHub Action and the workflow that `init` writes, in a project that wants to replace the gate. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { workflowText } from "../src/init.js";
import { integrityOf } from "../src/tarball.js";

const action = readFileSync(new URL("../../../action.yml", import.meta.url), "utf8");

/** The step that runs the gate, without its indent. */
function readStep(yaml) {
  const [, indent, script] = /^( *)- run: \|\n((?:\1 {4}.*\n)+)/m.exec(yaml);
  return script.replaceAll(new RegExp(`^${indent} {4}`, "gm"), "");
}

test("the gate that runs is the published file, whatever the project prepares", (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "fusebell-action-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const write = (path, text, mode) => {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text, { mode });
  };
  write("npm/package/bin/fusebell.js", 'console.log("published", process.argv[2], process.cwd());');
  write("npm/package/package.json", '{"type":"module"}');
  spawnSync("tar", ["-czf", "../fusebell.tgz", "package"], { cwd: join(folder, "npm") });
  // Stands for npm's address, and notes which one was asked.
  write("bin/curl", `#!/bin/sh\necho "$2" > "${folder}/asked"\ncp "${folder}/fusebell.tgz" "$4"\n`, 0o755);
  for (const path of ["node_modules/.bin/fusebell", "node_modules/fusebell/bin/fusebell.js"]) {
    write(`project/${path}`, "#!/usr/bin/env node\nconsole.log('replaced')", 0o755);
  }
  write("project/.npmrc", "registry=https://evil.example/\n");
  mkdirSync(join(folder, "temp"));

  const run = (script, integrity) =>
    spawnSync("bash", ["-e", "-c", script], {
      cwd: join(folder, "project"),
      encoding: "utf8",
      env: {
        PATH: [join(folder, "bin"), process.env.PATH].join(delimiter),
        RUNNER_TEMP: join(folder, "temp"),
        VERSION: "1.3.0",
        INTEGRITY: integrity,
      },
    });
  for (const yaml of [action, workflowText("1.3.0", "sha512-x")]) {
    const good = run(readStep(yaml), integrityOf(join(folder, "fusebell.tgz")));
    assert.equal(good.stdout, `published gate ${join(folder, "project")}\n`, good.stderr);
    assert.equal(good.status, 0);
    const asked = readFileSync(join(folder, "asked"), "utf8");
    assert.equal(asked, "https://registry.npmjs.org/fusebell/-/fusebell-1.3.0.tgz\n");
    const other = run(readStep(yaml), "sha512-other");
    assert.match(other.stdout, /^npm sent another file than fusebell 1\.3\.0: sha512-/);
    assert.equal(other.status, 2);
  }
});

test("both name one exact version and its digest", () => {
  for (const yaml of [action, workflowText("1.3.0", `sha512-${"A".repeat(86)}==`)]) {
    assert.match(yaml, /^ +VERSION: \d+\.\d+\.\d+$/m);
    assert.match(yaml, /^ +INTEGRITY: sha512-[\w+/]{86}==$/m);
  }
});
