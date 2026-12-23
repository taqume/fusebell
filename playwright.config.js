import { defineConfig } from "@playwright/test";

// The tests load the built pages at their real addresses, see e2e/sites.js. Run `npm run build:sites`
// first, or `npm run test:e2e`, which does both.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  timeout: 30_000,
  use: {
    // Set BROWSER_PATH to use an installed Chromium browser instead of Playwright's own.
    launchOptions: { executablePath: process.env.BROWSER_PATH },
  },
});
