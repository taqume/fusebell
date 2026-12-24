// Wakes both watchers. Vercel's free plan runs a schedule only once a day, and GitHub's schedule
// skips most of its runs: in our first eight hours it started one of about a hundred.
// Settings: TICK_URL and WATCH_URL in wrangler.jsonc, the secrets TICK_SECRET and GITHUB_TOKEN.
const GITHUB_EVERY_MINUTES = 5;

export default {
  async scheduled({ scheduledTime }, env) {
    const jobs = [wakeVercel(env)];
    const minute = Math.floor(scheduledTime / 60_000);
    if (env.GITHUB_TOKEN && minute % GITHUB_EVERY_MINUTES === 0) jobs.push(wakeGitHub(env));
    // One host's failure must not keep the other asleep. A thrown error marks the run as failed.
    const failed = (await Promise.allSettled(jobs)).filter(({ status }) => status === "rejected");
    if (failed.length) throw new Error(failed.map(({ reason }) => reason.message).join("; "));
  },
};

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
