// A passkey in software, for runs without a browser.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { encodeAssertion } from "@fusebell/core";

const sha256 = (data) => createHash("sha256").update(data).digest();
/** User present, user verified, and a passkey that is backed up. */
const FLAGS = 0x1d;

/** `host` is the site it was made on. A verifier accepts the passkeys of one site. */
export function softwarePasskey(verifier, host) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const point = publicKey.export({ type: "spki", format: "der" }).subarray(-65);
  return {
    kind: "external",
    verifier,
    key: new Uint8Array(point),
    sign(digest) {
      const challenge = Buffer.from(digest).toString("base64url");
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: "webauthn.get", challenge, origin: `https://${host}` }),
      );
      const authenticatorData = Buffer.concat([sha256(host), Buffer.from([FLAGS, 0, 0, 0, 0])]);
      const signature = sign("sha256", Buffer.concat([authenticatorData, sha256(clientDataJSON)]), privateKey);
      return encodeAssertion({ authenticatorData, clientDataJSON, signature });
    },
  };
}
