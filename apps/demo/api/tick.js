import { timingSafeEqual } from "node:crypto";
import { TESTNET } from "@fusebell/core";
import { connect, memoryStore, tick } from "@fusebell/watcher";
import { Keypair } from "@stellar/stellar-sdk/base";
import evidence from "../../../docs/evidence.json" with { type: "json" };

/**
 * The first watcher. apps/cron calls it every minute, and at once when npm shows a change.
 *
 * An instance that stays warm keeps what it saw. A cold one starts over and has lost the
 * signatures of releases that npm deleted meanwhile. The second watcher stores them.
 */
const seen = { evidence: memoryStore(), memory: new Map() };

/** Rounds share one Stellar account, whose transactions have to follow each other. */
let running = null;
let next = null;

/** Starts a round, or one more after the present one, which may have read npm already. */
function round() {
  if (!running) {
    running = watch().finally(() => (running = null));
    return running;
  }
  next ??= running
    .catch(() => {})
    .then(() => {
      next = null;
      return round();
    });
  return next;
}

function isAllowed(request) {
  const { TICK_SECRET: secret } = process.env;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request) {
  if (!isAllowed(request)) return new Response("Forbidden\n", { status: 403 });
  return Response.json(await round());
}

async function watch() {
  const hunter = Keypair.fromSecret(process.env.WATCHER_SECRET.trim());
  const chain = connect({ network: TESTNET, registry: evidence.registry, hunter });
  const peers = evidence.watchers.filter(({ address }) => address !== hunter.publicKey());
  return tick({ chain, packages: evidence.packages, peers, ...seen });
}
