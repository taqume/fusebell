import { CallRefused, type Receipt } from "./stellar.js";
import * as policy from "./generated/policy.js";
import * as registry from "./generated/registry.js";

/** Says which contract refused a call and why. Contracts reuse each other's error numbers. */

/** Addresses of one deployment, as in `deployment.json`. */
export interface Deployment {
  registry: string;
  policy: string;
  token: string;
  passkeyVerifier?: string;
  deviceVerifier?: string;
}

export type RefusingContract = "policy" | "registry" | "verifier" | "token" | "account" | "unknown";

export interface Refusal {
  contract: RefusingContract;
  /** Address of that contract, if the network named it. */
  address: string | null;
  code: number | null;
  /** The contract's own name for the error, such as `NotQueued`. */
  name: string;
  /** What it means for the account's owner. */
  text: string;
}

/** `contracts/verifier-passkey`. The key verifier has no numbers of its own. */
const VERIFIER: Record<number, string> = {
  1: "WrongRelyingParty",
  2: "InvalidKey",
  3: "InvalidSignatureData",
};
/** The network's contract for XLM and every issued asset. */
const TOKEN: Record<number, string> = {
  6: "AccountMissing",
  8: "NegativeAmount",
  9: "AllowanceTooLow",
  10: "BalanceTooLow",
  11: "BalanceFrozen",
  13: "TrustlineMissing",
};
/** OpenZeppelin's smart account and its WebAuthn library, which count from 3000. */
const ACCOUNT: Record<number, string> = {
  3000: "ContextRuleNotFound",
  3002: "UnvalidatedContext",
  3003: "ExternalVerificationFailed",
  3004: "NoSignersAndPolicies",
  3005: "PastValidUntil",
  3006: "SignerNotFound",
  3007: "DuplicateSigner",
  3008: "PolicyNotFound",
  3009: "DuplicatePolicy",
  3010: "TooManySigners",
  3011: "TooManyPolicies",
  3012: "MathOverflow",
  3013: "KeyDataTooLarge",
  3014: "ContextRuleIdsLengthMismatch",
  3015: "NameTooLong",
  3016: "UnauthorizedSigner",
  3017: "DelegatedSignerIsContextContract",
  3018: "SelfDelegatedSigner",
  3110: "SignaturePayloadInvalid",
  3111: "ClientDataTooLong",
  3112: "JsonParseError",
  3113: "TypeFieldInvalid",
  3114: "ChallengeInvalid",
  3115: "AuthDataFormatInvalid",
  3116: "PresentBitNotSet",
  3117: "VerifiedBitNotSet",
  3118: "BackupEligibilityAndStateNotSet",
  3119: "KeyDataInvalid",
};

const TEXTS: Record<string, string> = {
  AlreadyInstalled: "This rule of the account carries the policy already.",
  NotInstalled: "This rule of the account does not carry the policy.",
  InvalidSettings: "The policy does not accept these settings.",
  TwoSignersRequired: "The rule has to keep two devices.",
  SecondDeviceRequired: "This needs two devices.",
  Incident: "The account is locked: a package it follows had an incident.",
  Caution: "A package the account follows is accused, and the claim is not decided yet.",
  NotQueued: "This is above the daily limit for one device. Use two, or announce it and wait.",
  IncidentOpen: "The team has not closed the incident yet.",
  TooManyRecipients: "The account has no room for another saved recipient.",
  NotFound: "The policy knows no such payment or recipient.",
  IncidentsChanged: "Another incident happened since this order was prepared.",
  AllSignersRequired: "This needs every device of the rule.",
  NotThroughTheAccount: "Only the account itself may do this.",
  NotRegistered: "This team has not registered this package.",
  WrongRelyingParty: "This passkey belongs to another site than the one this verifier accepts.",
  ExternalVerificationFailed: "A device's signature does not fit.",
  ContextRuleNotFound: "The account has no such rule.",
  UnvalidatedContext: "The rule needs other or more devices for this.",
  ContextRuleIdsLengthMismatch: "The signature names a rule for fewer calls than the transaction makes.",
  VerifiedBitNotSet: "The device did not check who is using it.",
  BalanceTooLow: "The account does not hold that much.",
  TrustlineMissing: "The recipient does not accept this token.",
  AccountMissing: "The recipient's account does not exist.",
};

/** Works with a `CallRefused` and with the receipt of a transaction that failed on the ledger. */
export function explainRefusal(
  refusal: Pick<CallRefused, "errors" | "contract"> | Pick<Receipt, "errors" | "refusedBy">,
  deployment: Deployment,
): Refusal {
  const address = ("contract" in refusal ? refusal.contract : refusal.refusedBy) ?? null;
  const code = refusal.errors[0] ?? null;
  const contract = kindOf(address, code, deployment);
  const numbered = (names: Record<number, string>) => (code === null ? undefined : names[code]);
  const generated = (errors: Record<number, { message: string }>) =>
    code === null ? undefined : errors[code]?.message;
  const names: Record<RefusingContract, string | undefined> = {
    policy: generated(policy.Errors),
    registry: generated(registry.Errors),
    verifier: numbered(VERIFIER) ?? numbered(ACCOUNT),
    token: numbered(TOKEN),
    account: numbered(ACCOUNT),
    unknown: undefined,
  };
  const name = names[contract] ?? (code === null ? "NoContractError" : `Error ${code}`);
  return { contract, address, code, name, text: TEXTS[name] ?? `${address ?? "The network"}: ${name}` };
}

function kindOf(address: string | null, code: number | null, deployment: Deployment): RefusingContract {
  if (address === deployment.policy) return "policy";
  if (address === deployment.registry) return "registry";
  if (address === deployment.token) return "token";
  if (address && [deployment.passkeyVerifier, deployment.deviceVerifier].includes(address)) {
    return "verifier";
  }
  return code !== null && ACCOUNT[code] ? "account" : "unknown";
}
