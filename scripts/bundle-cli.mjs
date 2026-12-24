// Puts everything the CLI needs into its package, because only `fusebell` is published. It thus
// installs without a single dependency. The repository runs the same files that npm delivers.
import { copyFileSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const dir = path("../packages/cli/lib");

rmSync(dir, { recursive: true, force: true });
const { output } = await build({
  // One run for all, so they share their classes.
  input: {
    core: path("../packages/core/dist/index.js"),
    watcher: path("../packages/watcher/dist/index.js"),
    stellar: fileURLToPath(import.meta.resolve("@stellar/stellar-sdk/base")),
  },
  platform: "node",
  external: [/^node:/],
  output: { dir, format: "esm", chunkFileNames: "[name].js" },
  logLevel: "warn",
});
copyFileSync(path("../deployment.json"), `${dir}/deployment.json`);

/** The licences of the bundled packages ask for a copy of their text. */
const folders = new Set();
for (const module of output.flatMap((chunk) => chunk.moduleIds ?? [])) {
  const [, folder] = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(module) ?? [];
  if (folder) folders.add(folder);
}
const texts = [...folders].sort().map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const files = readdirSync(folder).filter((file) => /^(licen[cs]e|notice)/i.test(file));
  if (!files.length) throw new Error(`${name} ships no licence text`);
  const text = files.map((file) => readFileSync(join(folder, file), "utf8").trim()).join("\n\n");
  return `${name} ${version} (${license})\n\n${text}\n`;
});
writeFileSync(`${dir}/THIRD_PARTY_LICENSES.txt`, texts.join(`\n${"-".repeat(80)}\n\n`));
