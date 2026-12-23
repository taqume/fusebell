import { nativeToScVal, xdr } from "@stellar/stellar-sdk/base";
import { toRawSignature } from "./signature.js";

/** What `navigator.credentials.get()` returns, reduced to the bytes the verifier needs. */
export interface PasskeyAssertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** DER, as WebAuthn delivers it. */
  signature: Uint8Array;
}

/** Encodes an assertion as the passkey verifier's `WebAuthnSigData`. */
export function encodeAssertion(assertion: PasskeyAssertion): Uint8Array {
  const field = (name: string, bytes: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: nativeToScVal(bytes) });
  return xdr.ScVal.scvMap([
    field("authenticator_data", assertion.authenticatorData),
    field("client_data", assertion.clientDataJSON),
    field("signature", toRawSignature(assertion.signature)),
  ]).toXdr();
}
