// Wakes both watchers. Vercel's free plan runs a schedule only once a day, and GitHub's schedule
// skips most of its runs: in our first eight hours it started one of about a hundred.
// Between two minutes it reads npm's list of changes and wakes Vercel as soon as one of our packages
// is in it. One request covers all of npm, so the free plan's 50 requests per run are enough.
// Settings: TICK_URL, WATCH_URL and PACKAGES in wrangler.jsonc, the secrets TICK_SECRET and
// GITHUB_TOKEN.
const GITHUB_EVERY_MINUTES = 5;
const FEED = "https://replicate.npmjs.com/registry/";
const LOOK_EVERY_MS = 5_000;
/** The next run starts after a minute and wakes Vercel itself. */
const LOOKS = 11;
/** npm changes about two packages a second. */
const MOST_CHANGES = 1_000;

export default {
  async scheduled({ scheduledTime }, env) {
    const jobs = [wakeVercel(env), followNpm(env)];
    const minute = Math.floor(scheduledTime / 60_000);
    if (env.GITHUB_TOKEN && minute % GITHUB_EVERY_MINUTES === 0) jobs.push(wakeGitHub(env));
    // One host's failure must not keep the other asleep. A thrown error marks the run as failed.
    const failed = (await Promise.allSettled(jobs)).filter(({ status }) => status === "rejected");
    if (failed.length) throw new Error(failed.map(({ reason }) => reason.message).join("; "));
  },
};

async function followNpm(env) {
  const names = env.PACKAGES.map((name) => `"id":${JSON.stringify(name)}`);
  const wakes = [];
  let since = null;
  let failure = null;
  for (let look = 0; look <= LOOKS; look++) {
    if (look > 0) await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    try {
      const text = await readFeed(since);
      // The text is searched and not parsed, because a run may use ten milliseconds of the processor.
      if (since && names.some((name) => text.includes(name))) wakes.push(wakeVercel(env));
      since = /"(?:last|update)_seq":(\d+)/.exec(text)?.[1] ?? since;
      failure = null;
    } catch (error) {
      // One silent answer loses nothing: the next look starts from the same place.
      failure = error;
    }
  }
  const refused = (await Promise.allSettled(wakes)).find(({ status }) => status === "rejected");
  if (failure ?? refused) throw failure ?? refused.reason;
}

/** Without `since`, only the number of the latest change. */
async function readFeed(since) {
  const path = since ? `_changes?since=${since}&limit=${MOST_CHANGES}` : "";
  const response = await fetch(FEED + path, { signal: AbortSignal.timeout(LOOK_EVERY_MS) });
  if (!response.ok) throw new Error(`npm's list of changes answered ${response.status}`);
  return response.text();
}

async function wakeVercel({ TICK_URL, TICK_SECRET }) {
  const response = await fetch(TICK_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${TICK_SECRET}` },
  });
  // The text of an error stays in Cloudflare's log.
  if (!response.ok) throw new Error(`The watcher on Vercel answered ${response.status}`);
  const { status, problems } = await response.json();
  console.log(status, problems.join("; "));
}

async function wakeGitHub({ WATCH_URL, GITHUB_TOKEN }) {
  const response = await fetch(WATCH_URL, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${GITHUB_TOKEN}`,
      "user-agent": "fusebell-cron",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
}
