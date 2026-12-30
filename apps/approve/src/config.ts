import deployment from "../../../deployment.json";

/** Fixed at build time, so nobody can talk the page into trusting another site or contract. */

/** Sites that may ask for an approval. */
export const ALLOWED_ORIGINS: readonly string[] = import.meta.env.DEV
  ? ["http://localhost:5173"]
  : [`https://${deployment.siteHost}`];

/** The only contract a vault may be told to give orders to. */
export const POLICY = deployment.policy;

/** Fusebell's registries: the main one, and the one for the site's replay. */
export const REGISTRIES: readonly string[] = [deployment.registry, deployment.replayRegistry];

/** Checks the passkeys of this page. */
export const PASSKEY_VERIFIER = deployment.passkeyVerifier;
/** Checks plain Ed25519 keys. */
export const DEVICE_VERIFIER = deployment.deviceVerifier;
