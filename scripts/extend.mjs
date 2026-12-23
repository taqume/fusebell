// Pays rent for the deployed contracts, so that testnet does not archive them.
//   npm run extend
// New code lives for a week. This raises it to about 170 days; the network allows 180.
import { readFileSync } from "node:fs";
import { TESTNET, fromHex, submit, toHex } from "@fusebell/core";
import {
  Contract,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk/base";
import { createAccounts, server } from "./lib/testnet.mjs";

const LEDGERS_PER_DAY = 17_280;
const DAYS = 170;

const deployment = JSON.parse(readFileSync(new URL("../deployment.json", import.meta.url), "utf8"));
const { registry, replayRegistry, policy, deviceVerifier, passkeyVerifier, vaultWasm } = deployment;
const instances = [registry, replayRegistry, policy, deviceVerifier, passkeyVerifier].map(
  (address) => new Contract(address).getFootprint(),
);
const { entries } = await server.getLedgerEntries(...instances);
const codes = new Set([
  vaultWasm,
  ...entries.map(({ val }) => toHex(val.contractData.val.instance.executable.wasmHash.toBytes())),
]);
const keys = [
  ...instances,
  ...[...codes].map((code) =>
    xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: fromHex(code) })),
  ),
];

const [payer] = await createAccounts(1);
const draft = new TransactionBuilder(await server.getAccount(payer.publicKey()), {
  fee: "1000000",
  networkPassphrase: TESTNET.networkPassphrase,
})
  .addOperation(Operation.extendFootprintTtl({ extendTo: DAYS * LEDGERS_PER_DAY }))
  .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
  .setTimeout(120)
  .build();
const transaction = await server.prepareTransaction(draft);
transaction.sign(payer);
const { succeeded, hash, fee } = await submit(server, transaction);
if (!succeeded) throw new Error(`Transaction ${hash} failed`);

const extended = await server.getLedgerEntries(...keys);
const shortest = Math.min(...extended.entries.map((entry) => entry.liveUntilLedgerSeq));
const days = Math.floor((shortest - extended.latestLedger) / LEDGERS_PER_DAY);
console.log(`${keys.length} entries live for at least ${days} days, paid ${Number(fee) / 1e7} XLM`);
