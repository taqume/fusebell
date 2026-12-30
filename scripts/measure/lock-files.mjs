// Measures how often projects built on Stellar take in npm releases younger than the gate's 72 hours.
// Reads public Git history and npm metadata only. No file of a repository is checked out or run, and
// no package is downloaded. Writes docs/measurements/lock-files.json, without repository names.
//   npm run build && node scripts/measure/lock-files.mjs      needs git and a signed-in gh, about 4 minutes
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { MIN_AGE_HOURS, readLockfile, readPackages } from "@fusebell/core";

/** The rule for choosing repositories. None is chosen or left out by hand. */
const SEARCHES = ["topic:stellar", "topic:soroban", "org:stellar"];
const FILTERS = "stars:>=5 fork:false archived:false";
/** In the name, the description, the topics or the README. */
const COMPETITION = /hackathon|buildathon|hackerhouse|hacker house|dorahacks|devpost/i;
/** The topic "stellar" is also used in astronomy, so the project has to have a Stellar SDK package. */
const SDK = /"node_modules\/(@stellar\/[^"/]+|stellar-sdk|stellar-base|soroban-client)"/;
const DAYS = 365;

const HOUR = 3_600_000;
const AT_ONCE = 10;
const now = new Date();
const since = new Date(now - DAYS * 24 * HOUR);

const run = promisify(execFile);
const options = { maxBuffer: 1 << 30, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } };
const github = async (...args) => JSON.parse((await run("gh", ["api", ...args], options)).stdout);
/** Without Git's own cleaning, which would still write while a finished clone is deleted. */
const QUIET = ["-c", "maintenance.auto=false", "-c", "gc.auto=0"];
const git = async (folder, ...args) =>
  (await run("git", [...QUIET, "-C", folder, ...args], options)).stdout;

async function eachAtOnce(items, work) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) await work(item);
    }),
  );
}

const found = new Map();
for (const search of SEARCHES) {
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ q: `${search} ${FILTERS}`, per_page: "100", page: String(page) });
    const { items } = await github(`search/repositories?${query}`);
    for (const repository of items) found.set(repository.full_name, repository);
    if (items.length < 100) break;
  }
}

const folder = mkdtempSync(join(tmpdir(), "lock-files-"));
const counts = { competition: 0, withoutLockFile: 0, notOnStellar: 0, unreadable: 0, oldOrBrokenFiles: 0 };
const repositories = [];

/** Every change of these files in the period, oldest first, with the digests of both versions. */
async function readHistory(clone, paths) {
  const log = await git(
    clone, "log", "--no-merges", "--no-renames", "--reverse", "--raw", "--no-abbrev",
    "--format=%ct", `--since=${since.toISOString()}`, "--", ...paths,
  );
  const changes = [];
  let at;
  for (const line of log.split("\n")) {
    if (/^\d+$/.test(line)) at = new Date(Number(line) * 1_000);
    const [, before, after, status] = line.match(/^:\d+ \d+ (\w+) (\w+) (\w)\t/) ?? [];
    // A new lock file says nothing about an update, but its releases are known from then on.
    if (status === "M") changes.push({ at, before, after });
    if (status === "A") changes.push({ at, before: null, after });
  }
  return changes;
}

/** The npm packages in one version of a lock file. Null for the format before npm 7 and for a broken file. */
async function readVersions(clone, digest) {
  const text = await git(clone, "cat-file", "blob", digest);
  try {
    const packages = readLockfile(text).dependencies.filter(({ outside, bundled }) => !outside && !bundled);
    return packages.map(({ name, version }) => ({ name, version, id: `${name}@${version}` }));
  } catch {
    counts.oldOrBrokenFiles++;
    return null;
  }
}

/** What each change of a lock file brought into the repository for the first time. */
async function readUpdates(clone, paths) {
  const history = await readHistory(clone, paths);
  const digests = [...new Set(history.flatMap(({ before, after }) => [before, after]))].filter(Boolean);
  // All at once. Otherwise Git would ask GitHub for one file after another.
  const fetching = run(
    "git",
    [
      ...QUIET, "-c", "fetch.negotiationAlgorithm=noop", "-C", clone,
      "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--filter=blob:none", "--stdin", "origin",
    ],
    options,
  );
  fetching.child.stdin.end(digests.join("\n"));
  await fetching;
  const known = new Set();
  const updates = [];
  for (const { at, before, after } of history) {
    for (const { id } of (before && (await readVersions(clone, before))) || []) known.add(id);
    const fresh = ((await readVersions(clone, after)) ?? []).filter(({ id }) => !known.has(id));
    for (const { id } of fresh) known.add(id);
    if (before) updates.push({ at, fresh });
  }
  return updates;
}

await eachAtOnce(found.values(), async (repository) => {
  const { full_name, name, description, topics } = repository;
  if (COMPETITION.test([name, description, ...topics].join(" "))) return void counts.competition++;
  const clone = join(folder, full_name.replace("/", "__"));
  try {
    await run(
      "git",
      [...QUIET, "clone", "--quiet", "--bare", "--filter=blob:none", "--single-branch", repository.clone_url, clone],
      options,
    );
    const paths = (await git(clone, "ls-tree", "-r", "--name-only", "HEAD")).split("\n");
    const locks = paths.filter((path) => /(^|\/)package-lock\.json$/.test(path) && !path.includes("node_modules/"));
    if (locks.length === 0) return void counts.withoutLockFile++;
    const readme = paths.find((path) => /^readme(\.\w+)?$/i.test(path));
    if (readme && COMPETITION.test(await git(clone, "show", `HEAD:${readme}`))) {
      return void counts.competition++;
    }
    const files = await Promise.all(locks.map((path) => git(clone, "show", `HEAD:${path}`)));
    if (!files.some((text) => SDK.test(text))) return void counts.notOnStellar++;
    repositories.push(await readUpdates(clone, locks));
  } catch (error) {
    counts.unreadable++;
    console.error(error.message.split("\n", 2).join(" "));
  } finally {
    rmSync(clone, { recursive: true, force: true, maxRetries: 5 });
  }
});
rmSync(folder, { recursive: true, force: true });

const published = new Map();
const names = repositories.flat().flatMap(({ fresh }) => fresh.map(({ name }) => name));
await readPackages(
  names,
  (_, pkg) => {
    for (const { name, version, publishedAt } of pkg?.releases ?? []) {
      if (publishedAt) published.set(`${name}@${version}`, publishedAt);
    }
  },
  { onFailure: (name, error) => console.error(`${name}: ${error.message}`) },
);

/** Hours between npm's publication and the commit. Null if npm does not list the release any more. */
const ages = ({ at, fresh }) =>
  fresh.map(({ name, version }) => {
    const time = published.get(`${name}@${version}`);
    return time && time <= at ? (at - time) / HOUR : null;
  });
const isYoung = (age) => age !== null && age < MIN_AGE_HOURS;
const updates = repositories.map((changes) => changes.map(ages).filter((list) => list.length > 0));
const all = updates.flat(2);
const result = {
  measuredAt: now.toISOString(),
  method:
    `Public GitHub repositories with the topic stellar or soroban, or of the stellar organisation: ${FILTERS}. ` +
    "Their package-lock.json has a Stellar SDK package. " +
    "Left out if the name, description, topics or README mention a hackathon or a similar competition. " +
    `Every change of an existing package-lock.json on the default branch in the last ${DAYS} days. ` +
    "A release counts once per repository, when it first enters a lock file. Its age is the time from " +
    "npm's publication to the date of the commit.",
  repositoriesFound: found.size,
  ...counts,
  repositoriesRead: repositories.length,
  repositoriesWithUpdates: updates.filter((list) => list.length > 0).length,
  repositoriesWithYoung: updates.filter((list) => list.flat().some(isYoung)).length,
  updates: updates.flat().length,
  updatesWithYoung: updates.flat().filter((list) => list.some(isYoung)).length,
  newReleases: all.length,
  youngReleases: all.filter(isYoung).length,
  withoutAge: all.filter((age) => age === null).length,
};
const output = new URL("../../docs/measurements/", import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL("lock-files.json", output), `${JSON.stringify(result, null, 2)}\n`);
console.log(result);
