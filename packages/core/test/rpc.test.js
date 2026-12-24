import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { test } from "node:test";
import { createServer, neverOlderThan } from "@fusebell/core";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk/base";

/** An RPC address behind which several machines answer, some of them one ledger late. */
async function fakeRpc(t, ledgers, extra = () => ({})) {
  let calls = 0;
  const http = createHttpServer((request, response) => {
    request.resume();
    const latestLedger = ledgers[Math.min(calls++, ledgers.length - 1)];
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { latestLedger, ...extra(calls) } }));
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const server = createServer({ rpcUrl: `http://127.0.0.1:${http.address().port}` }, { allowHttp: true });
  return { server, calls: () => calls };
}

test("an answer older than our own transaction is asked again", async (t) => {
  const { server, calls } = await fakeRpc(t, [99, 99, 100]);
  neverOlderThan(server, 100);
  assert.equal((await server.getHealth()).latestLedger, 100);
  assert.equal(calls(), 3);
});

test("without a transaction of our own, every answer counts", async (t) => {
  const { server, calls } = await fakeRpc(t, [99]);
  assert.equal((await server.getHealth()).latestLedger, 99);
  assert.equal(calls(), 1);
});

const transaction = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), {
  fee: "100",
  networkPassphrase: Networks.TESTNET,
})
  .addOperation(Operation.bumpSequence({ bumpTo: "0" }))
  .setTimeout(60)
  .build();

test("an accepted transaction is never sent twice", async (t) => {
  // The second time, the ledger would hold it already and answer with a bad sequence number.
  const status = (calls) => ({ status: calls === 1 ? "PENDING" : "ERROR", hash: "00" });
  const { server, calls } = await fakeRpc(t, [99, 100], status);
  neverOlderThan(server, 100);
  assert.equal((await server.sendTransaction(transaction)).status, "PENDING");
  assert.equal(calls(), 1);
});

test("a machine that is behind may refuse a transaction that is valid", async (t) => {
  const status = (calls) => ({ status: calls === 1 ? "ERROR" : "PENDING", hash: "00" });
  const { server, calls } = await fakeRpc(t, [99, 100], status);
  neverOlderThan(server, 100);
  assert.equal((await server.sendTransaction(transaction)).status, "PENDING");
  assert.equal(calls(), 2);
});
