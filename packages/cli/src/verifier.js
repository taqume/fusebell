import { invoke, readWasmHash, submit, utf8 } from "#core";
import {
  Address,
  Contract,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  hash,
  nativeToScVal,
} from "#stellar";
import { DEPLOYMENT, loadKey, network, server } from "./project.js";
import { print } from "./text.js";

/** The network keeps an unused contract for about a week. This pays for some 170 days, of 180 allowed. */
const LIFETIME = 170 * 17_280;

/**
 * A passkey verifier accepts the passkeys of one site, which is fixed for good when it is created.
 * It runs the code of Fusebell's own verifier.
 */
export async function createVerifier(host) {
  assertHost(host);
  const key = loadKey();
  const { networkPassphrase } = network;
  const wasmHash = await readWasmHash(server, DEPLOYMENT.passkeyVerifier);
  if (!wasmHash) throw new Error("Fusebell's own passkey verifier cannot be read");
  const created = await invoke(
    server,
    networkPassphrase,
    key,
    Operation.createCustomContract({
      address: Address.fromString(key.publicKey()),
      wasmHash,
      constructorArgs: [nativeToScVal(hash(utf8(host)))],
      salt: crypto.getRandomValues(new Uint8Array(32)),
    }),
  );
  if (!created.succeeded) throw new Error(`Transaction ${created.hash} failed`);
  const verifier = created.returnValue;
  print(
    `Passkey verifier for ${host}: ${verifier}`,
    "It accepts passkeys of exactly this site. Use it as `verifier` of your users' passkeys.",
  );
  await extend(verifier, key);
}

/** Passkeys name their site by its host, in lower case and without a port. */
function assertHost(host) {
  let hostname = null;
  try {
    ({ hostname } = new URL(`https://${host}`));
  } catch {
    // Not even an address.
  }
  if (hostname !== host || !(host.includes(".") || host === "localhost") || /^[\d.]+$/.test(host)) {
    const hint = hostname?.includes(".") ? `. Did you mean ${hostname}?` : "";
    throw new Error(`"${host}" is not a host name such as wallet.example${hint}`);
  }
}

async function extend(contract, key) {
  const draft = new TransactionBuilder(await server.getAccount(key.publicKey()), {
    fee: "1000000",
    networkPassphrase: network.networkPassphrase,
  })
    .addOperation(Operation.extendFootprintTtl({ extendTo: LIFETIME }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly([new Contract(contract).getFootprint()]).build())
    .setTimeout(120)
    .build();
  const transaction = await server.prepareTransaction(draft);
  transaction.sign(key);
  const { succeeded, hash } = await submit(server, transaction);
  if (!succeeded) throw new Error(`The contract works, but its lifetime was not extended: ${hash} failed`);
}
