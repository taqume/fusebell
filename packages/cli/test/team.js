/** A team of three for tests, and transactions that one of its members prepared. */
import { TESTNET, utf8 } from "@fusebell/core";
import {
  Account,
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk/base";
import { DEFAULT_REGISTRY } from "../src/project.js";

const members = Array.from({ length: 3 }, () => Keypair.random());
const address = Keypair.random().publicKey();

export const team = {
  address,
  secrets: members.map((key) => key.secret()),
  members: members.map((key) => key.publicKey()),
  /** For `accounts` of the test's world. */
  account: { address, sequence: 1, signers: members.map((key) => key.publicKey()) },
};

/** `fusebell.json` of this team. */
export const projectWith = (...packages) => ({
  registry: DEFAULT_REGISTRY,
  team: address,
  packages: packages.map(([name, rule]) => ({ name, rule })),
});

const toArgument = (value) =>
  typeof value === "object" && !(value instanceof Uint8Array)
    ? value
    : nativeToScVal(typeof value === "string" ? utf8(value) : value, { type: "bytes" });

/**
 * The text of a transaction file that the first member signed. `args` leave out the owner, which is
 * the second one of every call.
 */
export function teamCall(method, [name, ...args], { registry }, { sequence = 1, until } = {}) {
  const builder = new TransactionBuilder(new Account(address, String(sequence)), {
    fee: "1000",
    networkPassphrase: TESTNET.networkPassphrase,
    timebounds: { minTime: 0, maxTime: until ?? Math.floor(Date.now() / 1_000) + 3_600 },
  }).addOperation(
    Operation.invokeContractFunction({
      contract: registry,
      function: method,
      args: [toArgument(name), Address.fromString(address).toScVal(), ...args.map(toArgument)],
    }),
  );
  const transaction = builder.build();
  transaction.sign(members[0]);
  return `${transaction.toXDR()}\n`;
}
