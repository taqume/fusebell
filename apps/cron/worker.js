// Wakes the watcher on Vercel once a minute, because Vercel's free plan runs a schedule only once
// a day. Two settings: TICK_URL in wrangler.jsonc and the secret TICK_SECRET.
export default {
  async scheduled(_controller, env) {
    const response = await fetch(env.TICK_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${env.TICK_SECRET}` },
    });
    // The text of an error stays in Cloudflare's log. A thrown error marks the run as failed.
    if (!response.ok) throw new Error(`The watcher answered ${response.status}`);
    const { status, problems } = await response.json();
    console.log(status, problems.join("; "));
  },
};
