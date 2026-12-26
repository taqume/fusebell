import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NPM_REGISTRY } from "#core";
import { judgeRecords, judgeRelease } from "./gate.js";
import { readProject } from "./project.js";
import { BUILD_ENVIRONMENT } from "./release.js";
import { integrityOf, readTarball } from "./tarball.js";
import { print } from "./text.js";

/** The first npm with `npm stage`, see docs.npmjs.com/staged-publishing. */
const FIRST_NPM = "11.15.0";
const STAGE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Compares a version that waits on npm with the file the team approved on Stellar. It only asks npm:
 * nothing is installed or run, and approving stays with a maintainer and their 2FA.
 */
export async function stage(id) {
  const project = readProject();
  if (id) checkId(id);
  const folder = mkdtempSync(join(tmpdir(), "fusebell-stage-"));
  try {
    checkNpm(folder);
    const item = id ? askNpm(folder, "view", id) : findWaiting(project, folder);
    askNpm(folder, "download", item.id);
    const file = join(folder, readdirSync(folder).find((name) => name.endsWith(".tgz")) ?? "");
    const { name, version } = JSON.parse(readTarball(file).get("package.json"));
    const shown = nameOf(item);
    const reasons = [
      shown === `${name}@${version}` ? [] : `npm shows ${shown}, but the file is ${name}@${version}`,
      await judgeRelease(project, file),
      await judgeRecords(project),
    ].flat();
    print(
      `${shown} waits on npm`,
      `  staged     ${item.createdAt ?? "unknown"} by ${item.actor ?? "unknown"}`,
      `  tag        ${item.tag ?? "none"}`,
      `  integrity  ${integrityOf(file)}`,
      "",
    );
    if (reasons.length) {
      print(
        "STOP  Do not approve it",
        ...reasons.map((reason) => `  ${reason}`),
        "",
        "To remove it from npm:",
        `  npm stage reject ${item.id}`,
      );
      process.exitCode = 1;
      return;
    }
    print(
      "OK  Your team approved this very file on Stellar. Publish it with 2FA:",
      `  npm stage approve ${item.id}`,
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const nameOf = ({ packageName, version }) => `${packageName}@${version}`;

function checkId(id) {
  if (!STAGE_ID.test(id)) throw new Error(`"${id}" is not a stage id. npm stage list shows them`);
}

/** The one version of our own packages that waits. The caller has to choose between several. */
function findWaiting({ packages }, folder) {
  const own = packages.filter(({ rule }) => rule === "own").map(({ name }) => name);
  const items = own.flatMap((name) => askNpm(folder, "list", name));
  for (const { id } of items) checkId(id);
  if (!items.length) throw new Error(`No version of ${own.join(" or ")} waits on npm`);
  if (items.length > 1) {
    const choices = items.map((item) => `  fusebell stage ${item.id}   ${nameOf(item)}`);
    throw new Error(["Several versions wait on npm. Name one:", ...choices].join("\n"));
  }
  return items[0];
}

function checkNpm(folder) {
  const version = runNpm(folder, ["--version"]).trim();
  if (version.localeCompare(FIRST_NPM, "en", { numeric: true }) < 0) {
    throw new Error(`This needs npm ${FIRST_NPM} or later, here is ${version}. npm install -g npm`);
  }
}

function askNpm(folder, command, subject) {
  const options = ["--json", "--registry", NPM_REGISTRY];
  const output = runNpm(folder, ["stage", command, subject, ...options]);
  return command === "download" ? undefined : JSON.parse(output);
}

/** Runs in an empty folder, so that no `.npmrc` of the project has a say. */
function runNpm(folder, args) {
  try {
    return execFileSync("npm", args, {
      cwd: folder,
      env: BUILD_ENVIRONMENT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("npm is not installed here");
    const { code, summary } = readFailure(error);
    if (code === "E401" || code === "ENEEDAUTH") {
      throw new Error("npm does not know you here. Run npm login, with write access to the package");
    }
    throw new Error(`npm ${args.slice(0, 2).join(" ")} failed: ${summary}`);
  }
}

/** With `--json`, npm writes what went wrong to its output too. */
function readFailure({ stdout, stderr, message }) {
  try {
    return JSON.parse(stdout).error;
  } catch {
    return { summary: stderr?.trim() || message };
  }
}
