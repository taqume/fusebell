import { timingSafeEqual } from "node:crypto";
import { TESTNET } from "@fusebell/core";
import { connect, memoryStore, tick } from "@fusebell/watcher";
import { Keypair } from "@stellar/stellar-sdk/base";
import evidence from "../../../docs/evidence.json" with { type: "json" };

/**
 * The first watcher. apps/cron calls it every minute. Two rounds at the same time do no harm,
 * because the contract accepts only one report.
 *
 * An instance that stays warm keeps what it saw. A cold one starts over and has lost the
 * signatures of releases that npm deleted meanwhile. The second watcher stores them.
 */
const seen = { evidence: memoryStore(), memory: new Map() };

function isAllowed(request) {
  const { TICK_SECRET: secret } = process.env;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request) {
  if (!isAllowed(request)) return new Response("Forbidden\n", { status: 403 });
  const hunter = Keypair.fromSecret(process.env.WATCHER_SECRET.trim());
  const chain = connect({ network: TESTNET, registry: evidence.registry, hunter });
  const result = await tick({ chain, packages: evidence.packages, ...seen });
  return Response.json(result);
}
