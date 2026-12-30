import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { xdr } from "@stellar/stellar-sdk/base";
import { describeRecord } from "../src/records.js";
import { confirmRepository, explain, spendable } from "../src/team.js";

const REGISTRY = "CC6ACSIQLHHXO6HQZPXZIKSKGKGTTROM4Y4QVJD7NAX2UFCRK2R6EAT5";
/** Diagnostic events of real refusals on testnet. */
const events = (...lines) => lines.map((line) => xdr.DiagnosticEvent.fromXDR(line, "base64"));
const TOO_LITTLE_XLM = events(
  "AAAAAAAAAAAAAAABvAFJEFnPd3jwy++UKkoyjTnFzOY5CqR/aC+qFFFWo+IAAAACAAAAAAAAAAMAAAAPAAAAB2ZuX2NhbGwAAAAADQAAACDXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAAA8AAAAIdHJhbnNmZXIAAAAQAAAAAQAAAAMAAAASAAAAAAAAAAC9h1OTh3iwEODM/m0JlUbyamtEVfxyo36Lv/2Gp87WxwAAABIAAAABvAFJEFnPd3jwy++UKkoyjTnFzOY5CqR/aC+qFFFWo+IAAAAKAAAAAAAAAAAAAADRjC4oAA==",
  "AAAAAAAAAAAAAAAB15KLcsJwPM/q9+uf9O9NUEpVqLl5/JtFDqLIQrTRzmEAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAAAAAAKAAAAEAAAAAEAAAAEAAAADgAAADFyZXN1bHRpbmcgYmFsYW5jZSBpcyBub3Qgd2l0aGluIHRoZSBhbGxvd2VkIHJhbmdlAAAAAAAABgAAAAABfXhAAAAABv///zBqIUj3AAAABn//////////",
  "AAAAAAAAAAAAAAABvAFJEFnPd3jwy++UKkoyjTnFzOY5CqR/aC+qFFFWo+IAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAAAAAAKAAAADgAAAEBlc2NhbGF0aW5nIGVycm9yIHRvIFZNIHRyYXAgZnJvbSBmYWlsZWQgaG9zdCBmdW5jdGlvbiBjYWxsOiBjYWxs",
);
const NO_NOTICE = events(
  "AAAAAAAAAAAAAAABvAFJEFnPd3jwy++UKkoyjTnFzOY5CqR/aC+qFFFWo+IAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAAAAAAYAAAADgAAADZlc2NhbGF0aW5nIE9rKFNjRXJyb3JUeXBlOjpDb250cmFjdCkgZnJhbWUtZXhpdCB0byBFcnIAAA==",
);

test("an error is named after the contract it comes from", () => {
  const error = "HostError: Error(Contract, #10)";
  const tokens = explain({ error, events: TOO_LITTLE_XLM }, REGISTRY);
  assert.match(tokens, /too little XLM/);
  assert.doesNotMatch(tokens, /InvalidGuardVersion/);

  const refusal = { error: "HostError: Error(Contract, #24)", events: NO_NOTICE };
  assert.equal(explain(refusal, REGISTRY), "The registry refused: NoticeRequired");
  const elsewhere = "CAOF2LD2JR7S2ERFUMP3AFVHCDTM2WMHIPHNJBJOWCZI7M6RIOSUZGLH";
  assert.equal(explain(refusal, elsewhere), `${REGISTRY} refused with error 24`);
  assert.equal(explain({ error: "HostError: Error(Budget, #5)\nlog", events: [] }, REGISTRY), "HostError: Error(Budget, #5)");
});

test("the reserve and open offers are not spendable", () => {
  const entry = (extra) => ({
    balance: 500_000_000n,
    numSubEntries: 3,
    ext: { type: "v0" },
    ...extra,
  });
  assert.equal(spendable(entry()), 475_000_000n);
  const liabilities = { selling: 100_000_000n, buying: 0n };
  const v1 = (ext) => ({ ext: { type: "v1", v1: { liabilities, ext } } });
  assert.equal(spendable(entry(v1({ type: "v0" }))), 375_000_000n);
  const v2 = { type: "v2", v2: { numSponsored: 1, numSponsoring: 2 } };
  assert.equal(spendable(entry(v1(v2))), 370_000_000n);
  assert.equal(spendable(entry({ balance: 5n })), 0n);
});

test("status shows units, the window and a planned withdrawal", () => {
  const record = {
    window: 1_800,
    repository: "23088740",
    fee: 500_000_000n,
    pot: 2_000_000_000n,
    count: 0,
    open: false,
    pending: 0,
    extraKeys: [],
    extraLogs: [],
    retired: false,
    leaving: null,
  };
  const chosen = { name: "axios", rule: "dependency" };
  assert.deepEqual(describeRecord(chosen, record), [
    "axios",
    "  rule        dependency, built by GitHub repository 23088740, 1800 seconds to show it",
    "  state       quiet, 0 incident(s) so far",
    "  bounty      200 XLM, pays 50 XLM per incident",
  ]);
  const leaving = Date.parse("2026-12-24T12:00:00Z") / 1_000;
  const lines = describeRecord({ ...chosen, rule: "own" }, { ...record, window: null, leaving });
  assert.equal(lines[1], "  rule        own package");
  assert.equal(
    lines[4],
    "  leaving     announced 2026-12-24T12:00:00.000Z, withdrawal from 2026-12-31T12:00:00.000Z until 2027-01-07T12:00:00.000Z",
  );
  const extraLogs = [{ key: new Uint8Array(65), issuer: new Uint8Array(32), since: leaving }];
  assert.deepEqual(describeRecord(chosen, { ...record, extraLogs, retired: true }).slice(4), [
    "  ! the owner ended this rule, it takes no new claims",
    "  ! the owner added 1 certificate log(s)",
  ]);
});

test("a second member signs only for the repository that npm's record names", async (t) => {
  const fixtures = "../../core/test/fixtures/stellar-sdk-17.5.0.attestations.json";
  const record = JSON.parse(readFileSync(new URL(fixtures, import.meta.url), "utf8"));
  let attestations = record;
  t.mock.method(globalThis, "fetch", async () => Response.json(attestations));
  const release = (version, hasPublishRecord) => ({ name: "sdk", version, hasPublishRecord });
  const releases = [release("17.5.0", true), release("17.6.0", false)];

  const line = await confirmRepository(releases, "33684726");
  assert.match(line, /^sdk@17\.5\.0 .*https:\/\/github\.com\/stellar\/js-stellar-sdk$/);
  await assert.rejects(confirmRepository(releases, "1"), /not by 1\. Not signed/);
  await assert.rejects(confirmRepository(releases.slice(1), "1"), /No release .* build record/);
  attestations = { attestations: [] };
  await assert.rejects(confirmRepository(releases, "33684726"), /not built by GitHub Actions/);
});
