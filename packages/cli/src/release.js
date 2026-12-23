import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { NpmError, encodeName, requestNpm, utf8 } from "@fusebell/core";
import { choosePackage, readProject } from "./project.js";
import { integrityOf, readTarball } from "./tarball.js";
import { packageArguments, propose } from "./team.js";
import { print } from "./text.js";

/** Scripts npm runs on the computer of everyone who installs the package. */
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
/** A file that grew by more than this is worth a look. */
const GROWTH = 1.5;

const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
  });

function buildTarball(folder, destination) {
  const output = run("npm", ["pack", "--json", "--silent", "--pack-destination", destination], folder);
  // Build scripts may print before npm's own answer.
  const packed = Object.values(JSON.parse(output.slice(output.search(/^[[{]/m))))[0];
  return join(destination, packed.filename);
}

/** Builds the exact file to publish. */
export function pack() {
  const path = buildTarball(process.cwd(), process.cwd());
  const name = relative(process.cwd(), path);
  print(
    `File       ${name}`,
    `Integrity  ${integrityOf(path)}`,
    "",
    "Next:",
    `  fusebell approve ${name}`,
    "  fusebell gate      passes 15 minutes after two members approved",
    `  npm publish ./${name}      this very file, do not pack again`,
  );
}

/** Rebuilds the release from committed source, shows what changed, then asks for the approval. */
export async function approve(path) {
  if (!path || !existsSync(path)) throw new Error("Name the package file: fusebell approve <tgz>");
  const project = readProject();
  const files = readTarball(path);
  const manifest = JSON.parse(files.get("package.json"));
  const { name, version } = manifest;
  const chosen = choosePackage(project, name);
  if (chosen.rule !== "own") throw new Error(`${name} is a dependency. Nobody can approve it here`);

  const integrity = integrityOf(path);
  const { rebuilt, commit } = rebuild();
  if (rebuilt !== integrity) {
    throw new Error(
      `The file does not match a clean build of commit ${commit}. Not approved.\n` +
        `  file         ${integrity}\n  clean build  ${rebuilt}`,
    );
  }
  print(
    `${name}@${version}`,
    `  integrity: ${integrity}`,
    `  clean build: matches commit ${commit}`,
    ...(await compare(files, manifest)),
    "",
  );
  await propose(project, "approve", {
    ...packageArguments(project, chosen),
    version: utf8(version),
    integrity: utf8(integrity),
  });
}

/** Builds the last commit in an empty folder, so local files cannot slip into the release. */
function rebuild() {
  const root = run("git", ["rev-parse", "--show-toplevel"]).trim();
  const commit = run("git", ["rev-parse", "HEAD"]).trim();
  const folder = mkdtempSync(join(tmpdir(), "fusebell-build-"));
  try {
    const source = join(folder, "source");
    run("git", ["clone", "--quiet", "--no-local", root, source]);
    if (existsSync(join(source, "package-lock.json"))) {
      run("npm", ["ci", "--ignore-scripts", "--silent"], source);
    }
    const path = buildTarball(resolve(source, relative(root, process.cwd())), folder);
    return { rebuilt: integrityOf(path), commit: commit.slice(0, 12) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Lines about what an attacker would have to change. */
async function compare(files, manifest) {
  const { name, version } = manifest;
  const previous = await latestRelease(name);
  const lines = [];
  const flag = (label, items) =>
    lines.push(`  ${label}: ${items.length ? `! ${items.join(", ")}` : "none"}`);

  lines.push(`  compared with: ${previous?.version ?? "nothing, this is the first release"}`);
  const before = previous?.dependencies ?? {};
  flag(
    "new or changed dependencies",
    Object.entries(manifest.dependencies ?? {})
      .filter(([dependency, range]) => before[dependency] !== range)
      .map(([dependency, range]) => `${dependency}@${range}`),
  );
  flag(
    "install scripts",
    INSTALL_SCRIPTS.filter((script) => manifest.scripts?.[script]).map(
      (script) => `${script}: ${manifest.scripts[script]}`,
    ),
  );
  const tag = previous && [`v${previous.version}`, previous.version].find(isTag);
  const hosts = [...new Set([...files.values()].flatMap(findHosts))];
  flag(
    tag ? "new network addresses" : "network addresses",
    tag ? hosts.filter((host) => !isInTag(tag, host)) : hosts,
  );
  const size = [...files.values()].reduce((sum, content) => sum + content.length, 0);
  const oldSize = previous?.dist.unpackedSize;
  const grown = oldSize && size > oldSize * GROWTH ? "! " : "";
  lines.push(`  size: ${grown}${size} bytes${oldSize ? `, was ${oldSize}` : ""}`);
  if (previous?.version === version) throw new Error(`${name}@${version} is already published`);
  return lines;
}

/** Metadata of the newest release. Its files are not downloaded. */
async function latestRelease(name) {
  try {
    const release = await (await requestNpm(`${encodeName(name)}/latest`)).json();
    return release.version.startsWith("0.0.0-") ? null : release;
  } catch (error) {
    if (error instanceof NpmError && error.status === 404) return null;
    throw error;
  }
}

function findHosts(content) {
  const matches = content.toString("latin1").matchAll(/\b(?:https?|wss?):\/\/([\w.-]+)/gi);
  return Array.from(matches, ([, host]) => host.toLowerCase());
}

const succeeds = (...args) => {
  try {
    execFileSync("git", args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const isTag = (tag) => succeeds("rev-parse", "--verify", "--quiet", `refs/tags/${tag}`);
const isInTag = (tag, text) => succeeds("grep", "-qiF", "-e", text, tag);

/** The file `gate` checks before a release. */
export function releaseInFolder() {
  if (!existsSync("package.json")) return null;
  const { name, version } = JSON.parse(readFileSync("package.json", "utf8"));
  const file = `${name.replace("@", "").replace("/", "-")}-${version}.tgz`;
  return existsSync(file) ? { name, version, integrity: integrityOf(file) } : { name, version };
}
