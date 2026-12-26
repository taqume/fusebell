import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { NpmError, encodeName, requestNpm, utf8 } from "#core";
import { LOCK_FILES } from "./gate.js";
import { choosePackage, readProject } from "./project.js";
import { integrityOf, readTarball } from "./tarball.js";
import { confirm, packageArguments, propose } from "./team.js";
import { print } from "./text.js";

/** Scripts npm runs on the computer of everyone who installs the package. */
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
/** Scripts npm runs while it packs. */
const PACK_SCRIPTS = ["prepack", "prepare", "postpack"];
/** A file that grew by more than this is worth a look. */
const GROWTH = 1.5;

/** Build scripts belong to the release under review, so they must not see the signing key. */
const { FUSEBELL_SECRET: _secret, FUSEBELL_IDENTITY: _identity, ...environment } = process.env;
/** An `.npmrc` in the release could otherwise name a program of its own as git. */
export const BUILD_ENVIRONMENT = { ...environment, npm_config_git: "git" };

const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    env: BUILD_ENVIRONMENT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
  });

/** Pass `--ignore-scripts` either way: the project's own `.npmrc` would decide otherwise. */
function buildTarball(folder, destination, ...options) {
  const pack = ["pack", "--json", "--silent", "--pack-destination", destination, ...options];
  const output = run("npm", pack, folder);
  // Build scripts may print before npm's own answer.
  const packed = Object.values(JSON.parse(output.slice(output.search(/^[[{]/m))))[0];
  return join(destination, packed.filename);
}

/** Builds the exact file to publish. */
export function pack() {
  const path = buildTarball(process.cwd(), process.cwd(), "--ignore-scripts=false");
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
export async function approve(path, options) {
  if (!path || !existsSync(path)) throw new Error("Name the package file: fusebell approve <tgz>");
  const project = readProject();
  const integrity = integrityOf(path);
  const { name, version } = await review(integrity, options);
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
export async function review(integrity, options) {
  const { rebuilt, commit, files } = await rebuild(options);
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
async function rebuild({ yes } = {}) {
  const root = run("git", ["rev-parse", "--show-toplevel"]).trim();
  const commit = run("git", ["rev-parse", "HEAD"]).trim();
  const folder = mkdtempSync(join(tmpdir(), "fusebell-build-"));
  try {
    const source = join(folder, "source");
    run("git", ["clone", "--quiet", "--no-local", root, source]);
    const packageFolder = resolve(source, relative(root, process.cwd()));
    const { scripts } = JSON.parse(readFileSync(join(packageFolder, "package.json"), "utf8"));
    const building = PACK_SCRIPTS.filter((name) => scripts?.[name]);
    if (building.length) {
      print(
        "To build this release, npm runs its own scripts on this computer:",
        ...building.map((name) => `  ! ${name}: ${scripts[name]}`),
        "They can read your files, stored keys included. Read them in the commit first, or do",
        "this review on a computer or in a container that holds only the key you sign with.",
      );
      if (!yes) await confirm("Run them?", "Nothing ran. Add --yes to run them without a question");
    }
    if (LOCK_FILES.some((name) => existsSync(join(source, name)))) {
      run("npm", ["ci", "--ignore-scripts", "--silent"], source);
    }
    const path = buildTarball(packageFolder, folder, `--ignore-scripts=${!building.length}`);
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
    installCommands(manifest, [...files.keys()]),
  );
  const tag = previous && [`v${previous.version}`, previous.version].find(isTag);
  const hosts = [...new Set([...files.values()].flatMap(findHosts))];
  flag(
    tag ? "new network addresses" : "network addresses",
    tag ? hosts.filter((host) => !namesHost(tag, host)) : hosts,
  );
  const size = [...files.values()].reduce((sum, content) => sum + content.length, 0);
  const oldSize = previous?.dist.unpackedSize;
  const grown = oldSize && size > oldSize * GROWTH ? "! " : "";
  lines.push(`  size: ${grown}${size} bytes${oldSize ? `, was ${oldSize}` : ""}`);
  if (previous?.version === version) throw new Error(`${name}@${version} is already published`);
  return lines;
}

/** What npm runs for everyone who installs the package. */
export function installCommands({ scripts = {}, gypfile }, files) {
  const own = INSTALL_SCRIPTS.filter((name) => scripts[name]);
  const lines = own.map((name) => `${name}: ${scripts[name]}`);
  // Without a command of the package's own, npm builds a native module from this file.
  const builds = files.some((file) => file.toLowerCase() === "binding.gyp") && gypfile !== false;
  if (builds && !scripts.preinstall && !scripts.install) {
    lines.unshift("install: node-gyp rebuild (binding.gyp)");
  }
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

/** Every host an address may lead to. In `https://a.example@b.example` that is the second one. */
export function findHosts(content) {
  const addresses = content
    .toString()
    .matchAll(/\b(?:https?|wss?):[\\/]{2,}(?=([^\s\\/?#]*))/gi);
  return Array.from(addresses, ([, authority]) => authority.split("@"))
    .flat()
    .flatMap((part) => part.match(/^[\p{L}\p{M}\p{N}_.-]+/u) ?? [])
    .map((host) => host.toLowerCase());
}

const succeeds = (args, cwd) => {
  try {
    execFileSync("git", args, { cwd, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const isTag = (tag) => succeeds(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`]);
/** Whether a release's source names this very host. `r.expert` is not `stellar.expert`. */
export function namesHost(tag, host, cwd) {
  const exact = `(^|[^[:alnum:]_.-])${host.replaceAll(".", "[.]")}([.]?$|[.]?[^[:alnum:]_.-])`;
  return succeeds(["grep", "-qiE", "-e", exact, tag], cwd);
}
