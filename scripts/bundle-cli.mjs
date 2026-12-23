// Puts core, watcher and the main registry's address into the CLI's package, because only
// `fusebell` is published. The repository runs the same files that npm delivers.
import { copyFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const dir = path("../packages/cli/lib");

rmSync(dir, { recursive: true, force: true });
await build({
  // One run for both, so they share their classes.
  input: {
    core: path("../packages/core/dist/index.js"),
    watcher: path("../packages/watcher/dist/index.js"),
  },
  platform: "node",
  external: [/^node:/, /^@stellar\//],
  output: { dir, format: "esm", chunkFileNames: "[name].js" },
  logLevel: "warn",
});
copyFileSync(path("../deployment.json"), `${dir}/deployment.json`);
