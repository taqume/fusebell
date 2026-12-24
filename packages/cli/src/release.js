import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { NpmError, encodeName, requestNpm, utf8 } from "#core";
import { choosePackage, readProject } from "./project.js";
import { integrityOf, readTarball } from "./tarball.js";
import { packageArguments, propose } from "./team.js";
import { print } from "./text.js";

/** Scripts npm runs on the computer of everyone who installs the package. */
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
/** A file that grew by more than this is worth a look. */
const GROWTH = 1.5;

/** Build scripts belong to the release under review, so they must not see the signing key. */
const { FUSEBELL_SECRET: _secret, FUSEBELL_IDENTITY: _identity, ...BUILD_ENVIRONMENT } = process.env;

const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    env: BUILD_ENVIRONMENT,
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
    `  fusebell gate ${name}      passes 15 minutes after two members approved`,
    `  npm publish ./${name}      this very file, do not pack again`,
  );
}

/** Rebuilds the release from committed source, shows what changed, then asks for the approval. */
export async function approve(path) {
  if (!path || !existsSync(path)) throw new Error("Name the package file: fusebell approve <tgz>");
  const project = readProject();
  const integrity = integrityOf(path);
  const { name, version } = await review(integrity);
  const chosen = choosePackage(project, name);
  if (chosen.rule !== "own") throw new Error(`${name} is a dependency. Nobody can approve it here`);
  await propose(project, "approve", {
    ...packageArguments(project, chosen),
    version: utf8(version),
    integrity: utf8(integrity),
  });
}

/**
 * Rebuilds the release and shows what changed. Every member does this on their own computer
 * before they sign, so one tricked computer is not enough.
 */
export async function review(integrity) {
  const { rebuilt, commit, files } = rebuild();
  if (rebuilt !== integrity) {
    throw new Error(
      `The file does not match a clean build of commit ${commit}. Not approved.\n` +
        `  file         ${integrity}\n  clean build  ${rebuilt}`,
    );
  }
  const manifest = JSON.parse(files.get("package.json"));
  print(
    `${manifest.name}@${manifest.version}`,
    `  integrity: ${integrity}`,
    `  clean build: matches commit ${commit}`,
    ...(await compare(files, manifest)),
    "",
  );
  return manifest;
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
    return {
      rebuilt: integrityOf(path),
      commit: commit.slice(0, 12),
      files: readTarball(path),
    };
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
  flag("new or changed dependencies", changedDependencies(previous, manifest));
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

/** Every kind that npm installs together with the package. */
const INSTALLED = ["dependencies", "optionalDependencies", "peerDependencies"];

export function changedDependencies(previous, manifest) {
  return INSTALLED.flatMap((kind) =>
    Object.entries(manifest[kind] ?? {})
      .filter(([name, range]) => previous?.[kind]?.[name] !== range)
      .map(([name, range]) => `${name}@${range}${kind === "dependencies" ? "" : ` (${kind})`}`),
  );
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
