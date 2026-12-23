import deployment from "../../../deployment.json";

/** Fixed at build time, so nobody can talk the page into trusting another site or contract. */

/** Sites that may ask for an approval. */
export const ALLOWED_ORIGINS: readonly string[] = import.meta.env.DEV
  ? ["http://localhost:5173"]
  : [`https://${deployment.siteHost}`];

/** The only contract a vault may be told to give orders to. */
export const POLICY = deployment.policy;
