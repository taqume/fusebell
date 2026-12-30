import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { test } from "node:test";
import { createServer, leaveWriteRoom, neverOlderThan } from "@fusebell/core";
import {
  Account,
  Contract,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";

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

const BUSY = "preflight queue full; retry later";

test("a simulation that met a full queue is asked again", async (t) => {
  const answer = (calls) => (calls < 3 ? { error: BUSY } : { transactionData: "", events: [] });
  const { server, calls } = await fakeRpc(t, [99], answer);
  assert.equal((await server._simulateTransaction(transaction)).error, undefined);
  assert.equal(calls(), 3);
});

test("a contract's own refusal is not asked again", async (t) => {
  const { server, calls } = await fakeRpc(t, [99], () => ({ error: "HostError: Error(Contract, #1)" }));
  assert.match((await server._simulateTransaction(transaction)).error, /Contract, #1/);
  assert.equal(calls(), 1);
});

test("an entry the simulation calls deleted gets room to stay", () => {
  // A balance that a failed payment did not touch is reported like this, but the network counts it.
  const contract = new Contract("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
  const call = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
    sorobanData: new SorobanDataBuilder().setResources(1_000, 0, 676).setResourceFee(5_000).build(),
  })
    .addOperation(contract.call("settle"))
    .setTimeout(60)
    .build();
  const balance = { toXDR: () => new Uint8Array(224) };
  const dataOf = (transaction) => transaction.toEnvelope().v1.tx.ext.sorobanData;

  const roomy = leaveWriteRoom(call, [
    { before: balance, after: null },
    { before: balance, after: balance },
  ]);
  assert.equal(dataOf(roomy).resources.writeBytes, 676 + 224);
  assert.ok(dataOf(roomy).resourceFee > 5_000n);
  assert.equal(BigInt(roomy.fee) - dataOf(roomy).resourceFee, 100n);
  assert.equal(leaveWriteRoom(call, [{ before: balance, after: balance }]), call);
});
