import { check as checkPackage } from "#core";
import { clean, toJson } from "./text.js";

/** Its output and exit codes are public. */
export async function check(spec, json) {
  const result = await checkPackage(spec);
  if (json) console.log(toJson(result, 2));
  else show(result);
  process.exitCode = result.signatureValid ? 0 : 1;
}

function show(result) {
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
  const { builtBy } = result;
  if (builtBy) {
    const number = builtBy.number ? `, GitHub's number ${builtBy.number}` : "";
    lines.push(`  built by         ${builtBy.url}${number}`);
  }
  console.log(lines.map(clean).join("\n"));
}
