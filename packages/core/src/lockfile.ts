import { parseYaml, type Yaml, type YamlMap } from "./yaml.js";

/** Reads the lock files of npm, pnpm and Yarn. They may come from a stranger's pull request. */

export interface Dependency {
  name: string;
  version: string;
  /** npm's SHA-512, or its SHA-1 where the lock file has no other. */
  integrity: string | null;
  /** It comes from another place than npm's registry. */
  outside: boolean;
  /** It lies inside its parent's file, so it has no address and digest of its own. */
  bundled: boolean;
  /** Yarn 2 and later keep a checksum of their own archive, which says nothing about npm's file. */
  ownChecksum?: true;
}

/** What a package or the project asks for, and what it got. */
export interface Request {
  name: string;
  range: string;
  locked: string;
}

export interface Lockfile {
  /** Every package, including indirect ones. */
  dependencies: Dependency[];
  /** The packages that the project or one of its workspaces names itself. */
  direct: Set<string>;
  /** pnpm notes ranges only for the packages that the project names itself. */
  requests: Request[];
}

/** Those that `readLockfile` reads. npm 11 and older prefer the first one, npm 12 ignores it. */
export const NPM_LOCK_FILES = ["npm-shrinkwrap.json", "package-lock.json"];
export const LOCK_FILES = [...NPM_LOCK_FILES, "pnpm-lock.yaml", "yarn.lock"];
/** Lock files of other package managers. */
export const OTHER_LOCK_FILES = ["bun.lock", "bun.lockb", "deno.lock"];

const REGISTRIES = ["https://registry.npmjs.org/", "https://registry.yarnpkg.com/"];
const PLAIN_VERSION = /^\d+\.\d+\.\d+(?:[-+][\w.+-]*)?$/;
const UNKNOWN =
  "This is no lock file that Fusebell reads: package-lock.json of npm 7 or later, " +
  "pnpm-lock.yaml of pnpm 8 or later, or yarn.lock";

const fromRegistry = (address: string | undefined) =>
  REGISTRIES.some((registry) => address?.startsWith(registry));

/** Recognises the format by its content, because a pasted text has no name. */
export function readLockfile(text: string): Lockfile {
  const read = text.trimStart().startsWith("{")
    ? readNpm
    : /^lockfileVersion:/m.test(text)
      ? readPnpm
      : /^__metadata:/m.test(text)
        ? readYarn
        : /^# yarn lockfile v1$/m.test(text)
          ? readYarnClassic
          : null;
  if (!read) throw new Error(UNKNOWN);
  const { dependencies, ...rest } = read(text);
  // One version may appear several times. Copies that differ are all judged.
  const different = new Map(dependencies.map((entry) => [JSON.stringify(entry), entry]));
  return { ...rest, dependencies: [...different.values()] };
}

/** The strongest digest is the one that package managers check. */
function pickDigest(integrity: string | undefined): string | null {
  const digests = integrity?.split(/\s+/).filter(Boolean) ?? [];
  const strong = digests.filter((digest) => digest.startsWith("sha512-"));
  // Two of them would accept two files.
  return (strong.length ? strong : digests).join(" ") || null;
}

/** `npm:real@^1.0.0` installs a package under another name. */
function readAlias(name: string, range: string): { name: string; range: string } {
  const [, real, wanted] = /^npm:(@?[^@]+)@(.+)$/.exec(range) ?? [];
  return real && wanted ? { name: real, range: wanted } : { name, range: range.replace(/^npm:/, "") };
}

/** Splits `@scope/name@rest` at the second `@`. */
function splitSpec(spec: string): [name: string, rest: string] {
  const at = spec.indexOf("@", 1);
  return at === -1 ? [spec, ""] : [spec.slice(0, at), spec.slice(at + 1)];
}

/* npm */

interface NpmEntry {
  name?: string;
  version?: string;
  integrity?: string;
  resolved?: string;
  link?: boolean;
  inBundle?: boolean;
  bundleDependencies?: string[] | boolean;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
}
type NpmEntries = Record<string, NpmEntry>;

const NPM_FOLDER = "node_modules/";

function readNpm(text: string): Lockfile {
  const file = JSON.parse(text) as { lockfileVersion?: number; packages?: NpmEntries; dependencies?: object };
  const { packages } = file;
  if (!packages) {
    if (file.lockfileVersion !== 1 && !file.dependencies) throw new Error(UNKNOWN);
    throw new Error("The lock file is too old. Run npm install with npm 7 or later");
  }
  const entries = Object.entries(packages);
  if (entries.some(([, entry]) => typeof entry !== "object" || Array.isArray(entry))) {
    throw new Error(UNKNOWN);
  }
  const bundles = findBundled(packages);
  const lockfile: Lockfile = { dependencies: [], direct: new Set(), requests: [] };
  for (const [path, entry] of entries) {
    const inside = path.includes(NPM_FOLDER);
    const wanted = { ...entry.dependencies, ...entry.devDependencies, ...entry.optionalDependencies };
    for (const [folder, range] of Object.entries(wanted)) {
      if (!inside) lockfile.direct.add(folder);
      const found = findInstalled(packages, path, folder);
      if (found) {
        const locked = String(packages[found]!.version);
        lockfile.requests.push({ ...readAlias(folder, String(range)), locked });
      }
    }
    // The project itself, workspaces and links to them come from this repository.
    if (!inside || entry.link) continue;
    const name = entry.name ?? path.slice(path.lastIndexOf(NPM_FOLDER) + NPM_FOLDER.length);
    const { resolved } = entry;
    const claimed = Boolean(entry.inBundle) && !resolved;
    const bundled = claimed && bundles.has(path);
    lockfile.dependencies.push({
      name: String(name),
      version: String(entry.version ?? "unknown"),
      // Without a parent that holds it, nothing says which file npm would install.
      integrity: claimed ? null : pickDigest(entry.integrity),
      outside: !claimed && !fromRegistry(resolved),
      bundled,
    });
  }
  return lockfile;
}

/** The folder that Node finds from this one: in its own node_modules, or in one further up. */
function findInstalled(packages: NpmEntries, from: string, name: string): string | undefined {
  const folders = from ? from.split("/") : [];
  for (; ; folders.pop()) {
    const path = [...folders, "node_modules", name].join("/");
    if (Object.hasOwn(packages, path)) return path;
    if (!folders.length) return undefined;
  }
}

/**
 * Folders that a package brings along in its own file: those it lists in `bundleDependencies`, and
 * what these need in turn.
 */
function findBundled(packages: NpmEntries): Set<string> {
  const found = new Set<string>();
  for (const [parent, entry] of Object.entries(packages)) {
    const list = entry.bundleDependencies;
    if (!list || !parent.includes(NPM_FOLDER) || !entry.resolved || !entry.integrity) continue;
    const names = Array.isArray(list) ? list : Object.keys(entry.dependencies ?? {});
    const waiting = names.map((name) => ({ from: parent, name: String(name) }));
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const path = findInstalled(packages, next.from, next.name);
      if (!path?.startsWith(`${parent}/`) || found.has(path)) continue;
      found.add(path);
      const { dependencies, optionalDependencies, peerDependencies } = packages[path]!;
      const needed = { ...dependencies, ...optionalDependencies, ...peerDependencies };
      for (const name of Object.keys(needed)) waiting.push({ from: path, name });
    }
  }
  return found;
}

/* pnpm */

const PNPM_LISTS = ["dependencies", "devDependencies", "optionalDependencies"];

const mapIn = (map: YamlMap, key: string): YamlMap => {
  const value = map.get(key) || new Map();
  if (!(value instanceof Map)) throw new Error(`"${key}" cannot be read`);
  return value;
};
const textIn = (map: YamlMap, key: string): string | undefined => {
  const value = map.get(key);
  if (value !== undefined && typeof value !== "string") throw new Error(`"${key}" cannot be read`);
  return value;
};
const asMap = (value: Yaml): YamlMap => {
  if (!(value instanceof Map)) throw new Error("An entry of the lock file cannot be read");
  return value;
};

function readPnpm(text: string): Lockfile {
  const lockfile: Lockfile = { dependencies: [], direct: new Set(), requests: [] };
  // Newer versions put a document about pnpm itself in front.
  for (const document of parseYaml(text)) {
    if (!document.size) continue;
    const major = Number.parseInt(textIn(document, "lockfileVersion") ?? "", 10);
    if (major !== 6 && major !== 9) {
      throw new Error("Fusebell reads pnpm-lock.yaml of pnpm 8 or later, in the versions 6 and 9");
    }
    const packages = mapIn(document, "packages");
    for (const [key, entry] of packages) {
      const dependency = readPnpmPackage(key, asMap(entry));
      if (dependency) lockfile.dependencies.push(dependency);
    }
    for (const key of mapIn(document, "snapshots").keys()) {
      const id = withoutPeers(key);
      if (packages.has(id)) continue;
      const [name, version] = splitSpec(id);
      lockfile.dependencies.push({ name, version, integrity: null, outside: false, bundled: false });
    }
    for (const importer of [document, ...[...mapIn(document, "importers").values()].map(asMap)]) {
      for (const list of PNPM_LISTS) readPnpmRequests(mapIn(importer, list), lockfile, true);
    }
    for (const catalog of mapIn(document, "catalogs").values()) {
      readPnpmRequests(asMap(catalog), lockfile, false);
    }
  }
  return lockfile;
}

/** `react-dom@18.2.0(react@18.2.0)` is one package, installed next to that peer. */
const withoutPeers = (key: string) => key.replace(/\(.*\)$/, "");

function readPnpmPackage(key: string, entry: YamlMap): Dependency | null {
  const resolution = mapIn(entry, "resolution");
  // A folder of this repository.
  if (textIn(resolution, "type") === "directory" || resolution.has("directory")) return null;
  // Version 6 writes a slash in front of what comes from the registry.
  const [name, version] = splitSpec(withoutPeers(key).replace(/^\//, ""));
  const tarball = textIn(resolution, "tarball");
  const plain = PLAIN_VERSION.test(version);
  return {
    name: plain ? name : (textIn(entry, "name") ?? name),
    version: plain ? version : (textIn(entry, "version") ?? version),
    integrity: pickDigest(textIn(resolution, "integrity")),
    outside: !plain || resolution.has("type") || (tarball !== undefined && !fromRegistry(tarball)),
    bundled: false,
  };
}

function readPnpmRequests(list: YamlMap, { direct, requests }: Lockfile, named: boolean): void {
  for (const [folder, value] of list) {
    if (named) direct.add(folder);
    const entry = asMap(value);
    const locked = withoutPeers(textIn(entry, "version") ?? "");
    const range = textIn(entry, "specifier") ?? "";
    // Of an alias, pnpm writes the real name in front of the version.
    const version = PLAIN_VERSION.test(locked) ? locked : splitSpec(locked.replace(/^\//, ""))[1];
    if (PLAIN_VERSION.test(version)) requests.push({ ...readAlias(folder, range), locked: version });
  }
}

/* Yarn 2 and later */

function readYarn(text: string): Lockfile {
  const lockfile: Lockfile = { dependencies: [], direct: new Set(), requests: [] };
  for (const document of parseYaml(text)) {
    for (const [key, value] of document) {
      if (key === "__metadata") continue;
      const entry = asMap(value);
      const resolution = textIn(entry, "resolution") ?? "";
      if (splitSpec(resolution)[1].startsWith("workspace:")) {
        for (const name of mapIn(entry, "dependencies").keys()) lockfile.direct.add(name);
      }
      const dependency = readYarnResolution(resolution, textIn(entry, "version") ?? "unknown");
      if (!dependency) continue;
      lockfile.dependencies.push(dependency);
      for (const spec of key.split(", ")) {
        const [folder, range] = splitSpec(spec);
        lockfile.requests.push({ ...readAlias(folder, range), locked: dependency.version });
      }
    }
  }
  return lockfile;
}

function readYarnResolution(resolution: string, version: string): Dependency | null {
  const [name, source] = splitSpec(resolution);
  // Folders of this repository.
  if (/^(workspace|link|portal):/.test(source)) return null;
  // A patch comes from this repository or from Yarn. The package below it comes from npm.
  if (source.startsWith("patch:")) {
    const below = decodeURIComponent(source.slice(6).split("#", 1)[0]!);
    return readYarnResolution(below, version);
  }
  const listed = source.startsWith("npm:") ? source.slice(4) : "";
  if (!PLAIN_VERSION.test(listed)) {
    return { name, version, integrity: null, outside: true, bundled: false };
  }
  return { name, version: listed, integrity: null, outside: false, bundled: false, ownChecksum: true };
}

/* Yarn 1 */

function readYarnClassic(text: string): Lockfile {
  const lockfile: Lockfile = { dependencies: [], direct: new Set(), requests: [] };
  for (const [specs, fields] of parseYarnClassic(text)) {
    const version = fields.get("version") ?? "unknown";
    const resolved = fields.get("resolved");
    const wanted = specs.map(splitSpec);
    // Folders of this repository.
    if (!resolved && wanted.every(([, range]) => /^(link|file):/.test(range))) continue;
    const sha1 = /#([0-9a-f]{40})$/.exec(resolved ?? "")?.[1];
    const digest = fields.get("integrity") ?? (sha1 && sha1Integrity(sha1));
    const requests = wanted.map(([name, range]) => ({ ...readAlias(name, range), locked: version }));
    lockfile.requests.push(...requests);
    for (const name of new Set(requests.map((request) => request.name))) {
      lockfile.dependencies.push({
        name,
        version,
        integrity: pickDigest(digest),
        outside: !fromRegistry(resolved),
        bundled: false,
      });
    }
  }
  return lockfile;
}

/** npm lists the SHA-1 of a file in hexadecimal, and lock files write it in Base64. */
export function sha1Integrity(hex: string): string {
  const bytes = hex.match(/../g) ?? [];
  return `sha1-${btoa(String.fromCharCode(...bytes.map((byte) => Number.parseInt(byte, 16))))}`;
}

const VALUE = String.raw`("(?:[^"\\]|\\.)*"|[^\s",:]\S*)`;
const FIELD = new RegExp(`^  (\\w+) ${VALUE}$`);
const NESTED = new RegExp(`^    ${VALUE} ${VALUE}$`);
const HEADER = /^(?:"(?:[^"\\]|\\.)*"|[^\s",#][^\s",]*)(?:, (?:"(?:[^"\\]|\\.)*"|[^\s",]+))*:$/;

function parseYarnClassic(text: string): [specs: string[], fields: Map<string, string>][] {
  const plain = (value: string) => (value.startsWith('"') ? (JSON.parse(value) as string) : value);
  const entries: [string[], Map<string, string>][] = [];
  const known = new Set<string>();
  let list = false;
  text.split(/\r\n|\r|\n/).forEach((line, i) => {
    const fields = entries.at(-1)?.[1];
    const [, name, value] = FIELD.exec(line) ?? [];
    if (!line.trim() || line.startsWith("#")) return;
    if (HEADER.test(line)) {
      const specs = line.slice(0, -1).match(/"(?:[^"\\]|\\.)*"|[^\s",]+/g)!.map(plain);
      if (specs.some((spec) => known.has(spec))) throw new Error(`Line ${i + 1} repeats an entry`);
      for (const spec of specs) known.add(spec);
      entries.push([specs, new Map()]);
      list = false;
    } else if (fields && name && value && !fields.has(name)) {
      fields.set(name, plain(value));
      list = false;
    } else if (fields && /^  \w+:$/.test(line)) list = true;
    else if (!list || !NESTED.test(line)) throw new Error(`Line ${i + 1} cannot be read`);
  });
  return entries;
}
