import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base } from "@playwright/test";

/**
 * Serves the built pages at their real addresses, with the headers from vercel.json. Origin checks,
 * passkeys and the content security policy then behave as they do for a visitor.
 */

export const DEMO = "https://fusebell.vercel.app";
export const APPROVE = "https://fusebell-approve.vercel.app";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

async function serveSite(context, origin, app) {
  const { headers } = JSON.parse(
    readFileSync(new URL(`../apps/${app}/vercel.json`, import.meta.url), "utf8"),
  );
  const common = Object.fromEntries(headers[0].headers.map(({ key, value }) => [key, value]));
  await serveBuild(context, origin, `apps/${app}`, common);
}

/** Serves what `vite build` wrote for one folder of this repository. */
export async function serveBuild(context, origin, project, common = {}) {
  const folder = fileURLToPath(new URL(`../${project}/`, import.meta.url));
  await context.route(`${origin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    const file = pathname === "/" ? "/index.html" : pathname;
    try {
      const body = readFileSync(join(folder, "dist", file));
      await route.fulfill({ body, headers: { ...common, "content-type": TYPES[extname(file)] } });
    } catch {
      await route.fulfill({ status: 404, body: "Not found" });
    }
  });
}

/** Adds the two sites and fails a test whose pages log an error. */
export const test = base.extend({
  context: async ({ context }, use) => {
    await serveSite(context, DEMO, "demo");
    await serveSite(context, APPROVE, "approve");
    await use(context);
  },
  /** Error messages of all pages. A test about a failure may empty it. */
  problems: [
    async ({ context }, use) => {
      const problems = [];
      context.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
      });
      context.on("weberror", (error) => problems.push(String(error.error())));
      await use(problems);
      base.expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";

/** Gives a page a passkey device that confirms its user without asking. */
export async function addPasskeyDevice(page) {
  const session = await page.context().newCDPSession(page);
  await session.send("WebAuthn.enable");
  const { authenticatorId } = await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { session, authenticatorId };
}
