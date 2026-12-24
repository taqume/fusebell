// Renders the pieces of the replay from apps/demo/art/scene.ts into apps/demo/public/art.
// Usage: node scripts/render-art.mjs. Set BROWSER_PATH to use an installed Chromium browser.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../apps/demo/", import.meta.url));
const server = await createServer({ root, server: { port: 5199 }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH });
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(String(error)));
  await page.goto("http://localhost:5199/art/index.html");
  await page.waitForFunction(() => "renderAll" in window);
  const images = await page.evaluate(() => window.renderAll());
  mkdirSync(`${root}public/art`, { recursive: true });
  for (const [name, url] of Object.entries(images)) {
    const data = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(`${root}public/art/${name}.webp`, data);
    console.log(name, data.length);
  }
} finally {
  await browser.close();
  await server.close();
}
