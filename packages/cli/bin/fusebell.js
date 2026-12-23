#!/usr/bin/env node
import { check } from "@fusebell/core";

const USAGE = `Usage: fusebell check <package>[@version] [--json]

Exit codes: 0 npm signature is valid, 1 it is not, 2 the check could not run`;

// Registry text is untrusted: drop control characters before printing it.
const clean = (value) => String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, "");

const args = process.argv.slice(2);
const json = args.includes("--json");
const [command, spec, ...rest] = args.filter((arg) => arg !== "--json");

if (command === "--help" || command === "-h") {
  console.log(USAGE);
} else if (command !== "check" || !spec || rest.length) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  try {
    const result = await check(spec);
    if (json) console.log(JSON.stringify(result, null, 2));
    else print(result);
    process.exitCode = result.signatureValid ? 0 : 1;
  } catch (error) {
    console.error(clean(error.message));
    process.exitCode = 2;
  }
}

function print(result) {
  const { stable, recorded, firstRecorded, gaps } = result.coverage;
  const share = stable ? Math.floor((recorded / stable) * 100) : 0;
  const { maintainers } = result;
  const lines = [
    `${result.name}@${result.version}`,
    `  npm signature    ${result.signatureValid ? "valid" : "NOT VALID"}`,
    `  publish record   ${result.hasPublishRecord ? "yes" : "none"}`,
    `  published        ${result.publishedAt} by ${result.publishedBy ?? "unknown"}`,
    `  can publish      ${maintainers.length} account(s): ${maintainers.join(", ")}`,
    `  coverage         ${recorded} of ${stable} stable releases have a publish record (${share}%)`,
  ];
  if (gaps.length) {
    lines.push(
      `  gaps             ${gaps.length} release(s) without one since ${firstRecorded}: ${gaps.slice(-5).join(", ")}`,
    );
  }
  console.log(lines.map(clean).join("\n"));
}
