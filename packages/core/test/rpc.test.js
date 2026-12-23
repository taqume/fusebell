import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { test } from "node:test";
import { createServer, neverOlderThan } from "@fusebell/core";

/** An RPC address behind which several machines answer, some of them one ledger late. */
async function fakeRpc(t, ledgers) {
  let calls = 0;
  const http = createHttpServer((request, response) => {
    request.resume();
    const latestLedger = ledgers[Math.min(calls++, ledgers.length - 1)];
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { latestLedger } }));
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
