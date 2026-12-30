import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { test } from "node:test";
import {
  cancelPayment,
  createServer,
  queuePayment,
  readQueue,
  recipientId,
  scvStruct,
  settingsScVal,
} from "@fusebell/core";
import {
  Address,
  Networks,
  StrKey,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk/base";

const contract = () => StrKey.encodeContract(randomBytes(32));
const account = () => StrKey.encodeEd25519PublicKey(randomBytes(32));
const address = (value) => Address.fromString(value).toScVal();
const number = (value, type) => nativeToScVal(value, { type });

const POLICY = contract();
const VAULT = contract();
const DELAY = 86_400;
const NOW = Math.floor(Date.now() / 1_000);
const QUEUE_TIME = 3 * 86_400;
const RENEWED_AT = NOW - DELAY - QUEUE_TIME - 1_000;
const SINCE = 100;

const key = (name, ...values) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), address(VAULT), number(0, "u32"), ...values]);
const queuedKey = ({ to, amount }) =>
  key("Queued", nativeToScVal(recipientId(to)), number(amount, "i128"));

/** A ledger with the vault's settings and `stored`, the payments its queue still holds. */
function ledgerWith(stored) {
  const settings = settingsScVal({
    registry: contract(),
    packages: [{ name: "a-package", owner: account() }],
    token: contract(),
    recipients: [],
    dailyLimit: 1n,
    queueDelay: DELAY,
  });
  return [
    [key("Settings"), settings],
    [
      key("Seen"),
      scvStruct({
        incidents: number(0, "u32"),
        at: number(RENEWED_AT, "u64"),
        during_incident: xdr.ScVal.scvBool(false),
      }),
    ],
    ...stored.map(({ at, ...payment }) => [queuedKey(payment), number(at, "u64")]),
  ].map(([entryKey, val]) => {
    const parts = {
      contract: Address.fromString(POLICY).toScAddress(),
      key: entryKey,
      durability: xdr.ContractDataDurability.persistent,
    };
    return {
      key: xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(parts)).toXdr("base64"),
      xdr: xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({ ...parts, ext: xdr.ExtensionPoint.v0(), val }),
      ).toXdr("base64"),
      lastModifiedLedgerSeq: SINCE,
    };
  });
}

function eventOf({ to, amount, rule = 0 }, ledger) {
  const value = scvStruct({
    rule_id: number(rule, "u32"),
    to: address(to),
    amount: number(amount, "i128"),
    ready_at: number(0, "u64"),
  });
  return {
    type: "contract",
    ledger,
    ledgerClosedAt: "2026-12-26T00:00:00Z",
    contractId: POLICY,
    id: `${BigInt(ledger) << 32n}-1`,
    transactionIndex: 1,
    operationIndex: 0,
    txHash: "00".repeat(32),
    topic: [],
    value: value.toXdr("base64"),
  };
}

/** An RPC whose `pages` are the answers to one question about events after another. */
async function rpc(t, { pages, entries, latest }) {
  const asked = [];
  const http = createHttpServer(async (request, response) => {
    const { id, method, params } = JSON.parse(await new Response(request).text());
    let answer;
    if (method === "getEvents") {
      asked.push(params);
      const page = pages[asked.length - 1];
      answer = page.error
        ? { error: page.error }
        : {
            result: {
              events: page.events,
              cursor: `${((BigInt(page.until) + 1n) << 32n) - 1n}-4294967295`,
              latestLedger: latest,
            },
          };
    } else {
      const wanted = entries.filter((entry) => params.keys.includes(entry.key));
      answer = { result: { entries: wanted, latestLedger: latest } };
    }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ jsonrpc: "2.0", id, ...answer }));
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const rpcUrl = `http://127.0.0.1:${http.address().port}`;
  return { server: createServer({ rpcUrl }, { allowHttp: true }), asked };
}

test("the queue lists what the ledger still holds, not what the events announced", async (t) => {
  const waiting = { to: account(), amount: 5_000_000_000n };
  const paid = { to: account(), amount: 5_000_000_000n };
  const renewed = { to: account(), amount: 7n };
  const otherRule = { to: account(), amount: 9n, rule: 1 };
  const expired = { to: account(), amount: 11n };
  const at = NOW - DELAY;
  const { server } = await rpc(t, {
    latest: 200,
    pages: [
      {
        // One was announced twice. It is still one payment.
        events: [waiting, paid, renewed, expired, otherRule, waiting].map((p, i) => eventOf(p, 110 + i)),
        until: 200,
      },
    ],
    // The policy keeps payments that a renewal made void. One of the same second is void as well.
    entries: ledgerWith([
      { ...waiting, at },
      { ...renewed, at: RENEWED_AT },
      { ...expired, at: at - QUEUE_TIME },
    ]),
  });
  assert.deepEqual(await readQueue(server, POLICY, VAULT, SINCE), [
    {
      ...waiting,
      readyAt: new Date((at + DELAY) * 1_000),
      expiresAt: new Date((at + DELAY + QUEUE_TIME) * 1_000),
    },
  ]);
});

test("an empty answer about old ledgers does not end the search", async (t) => {
  const late = { to: account(), amount: 3n };
  const { server, asked } = await rpc(t, {
    latest: 25_000,
    pages: [
      { events: [], until: 10_099 },
      { events: [], until: 20_099 },
      { events: [eventOf(late, 24_000)], until: 25_000 },
    ],
    entries: ledgerWith([{ ...late, at: NOW }]),
  });
  const queue = await readQueue(server, POLICY, VAULT, SINCE);
  assert.deepEqual(queue.map(({ to }) => to), [late.to]);
  assert.equal(asked.length, 3);
  assert.equal(asked[0].startLedger, SINCE);
});

test("a queue that cannot be read is an error, not an empty list", async (t) => {
  const tooOld = await rpc(t, {
    latest: 200,
    pages: [{ error: { code: -32600, message: "startLedger must be within the ledger range" } }],
    entries: ledgerWith([]),
  });
  await assert.rejects(readQueue(tooOld.server, POLICY, VAULT, SINCE), { message: /ledger range/ });
  const noPolicy = await rpc(t, { latest: 200, pages: [{ events: [], until: 200 }], entries: [] });
  await assert.rejects(readQueue(noPolicy.server, POLICY, VAULT, SINCE), /does not carry/);
});

test("a cancellation names the same payment as its announcement", () => {
  const payment = { to: account(), amount: 5n };
  const argumentsOf = (operation) =>
    operation.body.invokeHostFunctionOp.hostFunction.invokeContract.args.map((value) => scValToNative(value));
  const [policy, method, order] = argumentsOf(cancelPayment(VAULT, POLICY, payment));
  assert.equal(method, "cancel");
  assert.deepEqual([policy, "queue", order], argumentsOf(queuePayment(VAULT, POLICY, payment)));
  assert.deepEqual(order, [VAULT, 0, payment.to, payment.amount]);
});

test("a saved recipient keeps the number of an M address apart from the account", () => {
  const base = account();
  const muxed = StrKey.encodeMed25519PublicKey(
    Uint8Array.from([...StrKey.decodeEd25519PublicKey(base), 0, 0, 0, 0, 0, 0, 1, 2]),
  );
  const settings = { registry: contract(), packages: [], token: contract(), dailyLimit: 1n, queueDelay: 0 };
  const { recipients } = scValToNative(settingsScVal({ ...settings, recipients: [muxed, base] }));
  assert.deepEqual(
    recipients.map(({ address, id }) => [address, id ?? null]),
    [
      [base, 258n],
      [base, null],
    ],
  );
});
