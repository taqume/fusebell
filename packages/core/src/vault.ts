import {
  Address,
  authorizeEntry,
  authorizeInvocation,
  hash,
  nativeToScVal,
  xdr,
  type Keypair,
  type SigningCallback,
} from "@stellar/stellar-sdk/base";
import { compareBytes } from "./bytes.js";

/** The rule every vault starts with, and the one that carries the policy. */
export const MAIN_RULE = 0;

/** An existing Stellar account. It signs a nested authorization entry, for example in Varial. */
export interface DelegatedSigner {
  kind: "delegated";
  address: string;
  sign: Keypair | SigningCallback;
}

/** A key checked by a verifier contract, such as a passkey. */
export interface ExternalSigner {
  kind: "external";
  verifier: string;
  key: Uint8Array;
  /**
   * Signs the 32-byte digest and returns the bytes the verifier expects. `request` is the XDR the
   * digest was made from, for a device that wants to see what it signs.
   */
  sign: (digest: Uint8Array, request: Uint8Array) => Promise<Uint8Array> | Uint8Array;
}

export type VaultSigner = DelegatedSigner | ExternalSigner;

const symbol = (name: string) => xdr.ScVal.scvSymbol(name);
const bytes = (data: Uint8Array) => nativeToScVal(data, { type: "bytes" });
const address = (value: string) => Address.fromString(value).toScVal();

/** A contract struct: a map with its field names in order. */
export function scvStruct(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  const entries = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1));
  return xdr.ScVal.scvMap(
    entries.map(([name, val]) => new xdr.ScMapEntry({ key: symbol(name), val })),
  );
}

/** What identifies a signer, without the means to sign. */
export type SignerId =
  | Pick<DelegatedSigner, "kind" | "address">
  | Pick<ExternalSigner, "kind" | "verifier" | "key">;

/** The signer as OpenZeppelin's smart account stores it. */
export function signerScVal(signer: SignerId): xdr.ScVal {
  return signer.kind === "delegated"
    ? xdr.ScVal.scvVec([symbol("Delegated"), address(signer.address)])
    : xdr.ScVal.scvVec([symbol("External"), address(signer.verifier), bytes(signer.key)]);
}

/**
 * The network rejects a signature map whose keys are out of its own order: variant name, address,
 * then key bytes. Sorting by XDR would differ for keys of unequal length.
 */
export function compareSigners(a: SignerId, b: SignerId): number {
  if (a.kind !== b.kind) return a.kind === "delegated" ? -1 : 1;
  const addressOf = (signer: SignerId) =>
    address(signer.kind === "delegated" ? signer.address : signer.verifier).toXdr();
  const byAddress = compareBytes(addressOf(a), addressOf(b));
  if (byAddress !== 0 || a.kind === "delegated" || b.kind === "delegated") return byAddress;
  return compareBytes(a.key, b.key);
}

const ruleIds = (rule: number, calls: number) =>
  xdr.ScVal.scvVec(Array.from({ length: calls }, () => nativeToScVal(rule, { type: "u32" })));

/** How many calls a vault authorises: this one and those it makes inside, such as a transfer. */
export function countCalls({ subInvocations }: xdr.SorobanAuthorizedInvocation): number {
  return subInvocations.reduce((sum, call) => sum + countCalls(call), 1);
}

/** What every signer commits to: this vault, this rule and this one transaction. */
export function authPreimage(
  vault: string,
  signaturePayload: Uint8Array,
  rule = MAIN_RULE,
  calls = 1,
): xdr.ScVal {
  return scvStruct({
    account: address(vault),
    // The account wants a rule for every call.
    context_rule_ids: ruleIds(rule, calls),
    signature_payload: bytes(signaturePayload),
  });
}

/** The digest an external signer signs. For a passkey this is the WebAuthn challenge. */
export function authDigest(
  vault: string,
  signaturePayload: Uint8Array,
  rule = MAIN_RULE,
  calls = 1,
): Uint8Array {
  return hash(authPreimage(vault, signaturePayload, rule, calls).toXdr());
}

export interface VaultAuthOptions {
  vault: string;
  signers: VaultSigner[];
  /** The rule of the account to sign under. `MAIN_RULE` if left out. */
  rule?: number;
  /** First ledger in which the signatures are no longer valid. */
  validUntilLedger: number;
  networkPassphrase: string;
}

/**
 * Signs a vault call. Returns the signed entry, followed by one entry for each delegated signer.
 * Simulation never reports those extra entries, because the vault asks for them from inside its
 * own `__check_auth`.
 */
export async function buildVaultAuth(
  entry: xdr.SorobanAuthorizationEntry,
  options: VaultAuthOptions,
): Promise<xdr.SorobanAuthorizationEntry[]> {
  const { vault, signers, rule = MAIN_RULE, validUntilLedger, networkPassphrase } = options;
  const calls = countCalls(entry.rootInvocation);
  let payload = new Uint8Array();

  const signed = await authorizeEntry(
    entry,
    async (preimage, signaturePayload) => {
      payload = Uint8Array.from(signaturePayload);
      const digest = authDigest(vault, payload, rule, calls);
      const signatures = await Promise.all(
        [...signers].sort(compareSigners).map(async (signer) => {
          const proof =
            signer.kind === "external"
              ? await signer.sign(digest, preimage.toXdr())
              : new Uint8Array();
          return new xdr.ScMapEntry({ key: signerScVal(signer), val: bytes(proof) });
        }),
      );
      const signatureScVal = scvStruct({
        context_rule_ids: ruleIds(rule, calls),
        signers: xdr.ScVal.scvMap(signatures),
      });
      return { signatureScVal };
    },
    validUntilLedger,
    networkPassphrase,
  );

  const nested: xdr.SorobanAuthorizationEntry[] = [];
  // One after another: a wallet cannot show two signature windows at once.
  for (const signer of signers) {
    if (signer.kind !== "delegated") continue;
    const invocation = new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(vault).toScAddress(),
            functionName: "__check_auth",
            args: [authPreimage(vault, payload, rule, calls)],
          }),
        ),
      subInvocations: [],
    });
    nested.push(
      await authorizeInvocation({
        signer: signer.sign,
        validUntilLedgerSeq: validUntilLedger,
        invocation,
        publicKey: signer.address,
        networkPassphrase,
      }),
    );
  }
  return [signed, ...nested];
}
