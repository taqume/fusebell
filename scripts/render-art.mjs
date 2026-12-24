// Renders the bell of the replay and the seal from apps/demo/art/scene.ts into apps/demo/public/art.
// Usage: node scripts/render-art.mjs [folder] [scale]. Set BROWSER_PATH to use an installed Chromium browser.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const [folder, scale = "1"] = process.argv.slice(2);
const root = fileURLToPath(new URL("../apps/demo/", import.meta.url));
const target = folder ?? `${root}public/art`;
const server = await createServer({ root, server: { port: 5199 }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH });
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(String(error)));
  await page.goto("http://localhost:5199/art/index.html");
  await page.waitForFunction(() => "renderArt" in window);
  const images = await page.evaluate((scale) => window.renderArt(scale), Number(scale));
  mkdirSync(target, { recursive: true });
  for (const [name, image] of Object.entries(images)) {
    writeFileSync(`${target}/${name}.webp`, Buffer.from(image.split(",")[1], "base64"));
  }
} finally {
  await browser.close();
  await server.close();
}
