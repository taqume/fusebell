// Calls to one registry, shared by the scripts that record evidence.
import { CALL_OPTIONS, TESTNET, registry as contract, sendCall, submit } from "@fusebell/core";
import { server } from "./testnet.mjs";

export function connectRegistry(contractId) {
  const clientOf = (publicKey) =>
    new contract.Client({ contractId, ...TESTNET, server, publicKey });
  const succeeded = (method, receipt) => {
    if (!receipt.succeeded) throw new Error(`${method} failed: ${receipt.hash}`);
    return receipt;
  };
  return {
    async call(source, method, args) {
      const call = await clientOf(source.publicKey())[method](args, CALL_OPTIONS);
      return succeeded(method, await sendCall(server, call, source));
    },
    /** The team's account needs two of its three members. */
    async teamCall(team, members, method, args) {
      const { built, simulation } = await clientOf(team)[method](args, CALL_OPTIONS);
      if (simulation.error) throw new Error(simulation.error);
      built.sign(members[0], members[1]);
      return succeeded(method, await submit(server, built));
    },
  };
}
