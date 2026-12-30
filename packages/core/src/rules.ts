import { Address, nativeToScVal } from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { readEntries, readInstance, variant } from "./ledger-entries.js";
import { joinRecipient, type VaultSettings } from "./vault-calls.js";
import { MAIN_RULE, compareSigners, type SignerId } from "./vault.js";

/** Reads the rules of an OpenZeppelin smart account and finds ways around the policy. */

export interface OpenRule {
  id: number;
  name: string;
  /** False if the rule depends on something that cannot be judged from outside. */
  certain: boolean;
}

/** Another rule lets one key do what the policy is there to refuse. */
export class OpenRules extends Error {
  constructor(readonly rules: OpenRule[]) {
    const list = rules.map(({ id, name, certain }) => {
      return `rule ${id} "${name}" ${certain ? "allows it" : "may allow it"} without them`;
    });
    super(
      `Your devices and the policy could be avoided: ${list.join(", ")}. ` +
        "Remove such a rule or give it the policy too, then subscribe again",
    );
    this.name = "OpenRules";
  }
}

/** A device on the main rule that the owner did not name. */
export class UnknownDevices extends Error {
  constructor(readonly signers: StoredSigner[]) {
    super(`The account lists ${signers.length} device(s) that its owner does not know`);
    this.name = "UnknownDevices";
  }
}

/** A signer with the number the account gave it. */
export type StoredSigner = SignerId & { id: number };

export interface AccountRule {
  id: number;
  name: string;
  /** What the rule is for: `Default`, `CallContract`, `CreateContract` or a newer kind. */
  kind: string;
  /** The contract of a `CallContract` rule. */
  target: string | null;
  /** The last ledger in which it works, or null. */
  validUntil: number | null;
  signers: StoredSigner[];
  policies: string[];
}

/** Rules of these kinds only deploy contracts. A payment made by a deployment needs its own rule. */
const DEPLOYMENTS = ["CreateContract", "CreateContractExternalRef"];

const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

/** Reads every rule of an OpenZeppelin smart account. Throws if one of them cannot be read. */
export async function readRules(
  server: Server,
  account: string,
): Promise<{ rules: AccountRule[]; latestLedger: number }> {
  const instance = await readInstance(server, account);
  const nextId = instance?.get("NextId") as number | undefined;
  if (!instance || !nextId) throw new Error(`${account} is not an OpenZeppelin smart account`);

  const read = async <T>(key: string, ids: number[]) =>
    (await readEntries(server, account, ids.map((id) => variant(key, u32(id))))) as (T | undefined)[];
  const numbers = Array.from({ length: nextId }, (_, id) => id);
  const stored = await read<{
    name: string;
    /** The kind, and what it is for. */
    context_type: [string, ...unknown[]];
    valid_until: number | null | undefined;
    signer_ids: number[];
    policy_ids: number[];
  }>("ContextRuleData", numbers);
  // Numbers of removed rules have no entry. Neither may one that the network has archived.
  const found = stored.filter(Boolean).length;
  const count = instance.get("Count");
  if (found !== count) throw new Error(`Only ${found} of ${count} rules of ${account} can be read`);

  /** What several rules share, by its number. */
  const readShared = async <T>(key: string, ids: number[]) => {
    const wanted = [...new Set(ids)];
    const entries = await read<T>(key, wanted);
    if (entries.includes(undefined)) throw new Error(`A rule of ${account} cannot be read completely`);
    return new Map(wanted.map((id, i) => [id, entries[i]!]));
  };
  const [signers, policies] = await Promise.all([
    readShared<{ signer: ["Delegated", string] | ["External", string, Uint8Array] }>(
      "SignerData",
      stored.flatMap((rule) => rule?.signer_ids ?? []),
    ),
    readShared<{ policy: string }>("PolicyData", stored.flatMap((rule) => rule?.policy_ids ?? [])),
  ]);
  const signerOf = (id: number): StoredSigner => {
    const [kind, address, key] = signers.get(id)!.signer;
    return kind === "Delegated"
      ? { id, kind: "delegated", address }
      : { id, kind: "external", verifier: address, key: Uint8Array.from(key!) };
  };
  const rules = stored.flatMap((rule, id) => {
    if (!rule) return [];
    const [kind, target] = rule.context_type;
    return {
      id,
      name: String(rule.name),
      kind,
      target: kind === "CallContract" ? String(target) : null,
      validUntil: rule.valid_until ?? null,
      signers: rule.signer_ids.map(signerOf),
      policies: rule.policy_ids.map((policy) => policies.get(policy)!.policy),
    };
  });
  return { rules, latestLedger: instance.latestLedger };
}

/** What the policy stores for one rule of an account, or null. */
export async function readSettings(
  server: Server,
  policy: string,
  account: string,
  rule = MAIN_RULE,
): Promise<VaultSettings | null> {
  const key = variant("Settings", Address.fromString(account).toScVal(), u32(rule));
  const [found] = (await readEntries(server, policy, [key])) as [
    | {
        registry: string;
        packages: { name: Uint8Array; owner: string }[];
        token: string;
        recipients: { address: string; id?: bigint | null }[];
        daily_limit: bigint;
        queue_delay: bigint;
      }
    | undefined,
  ];
  if (!found) return null;
  return {
    registry: found.registry,
    packages: found.packages.map(({ name, owner }) => ({ name: new TextDecoder().decode(name), owner })),
    token: found.token,
    recipients: found.recipients.map(joinRecipient),
    dailyLimit: found.daily_limit,
    queueDelay: Number(found.queue_delay),
  };
}

/** Whether two rules would allow the same. The order of lists says nothing. */
export function sameSettings(a: VaultSettings, b: VaultSettings): boolean {
  const text = ({ registry, packages, token, recipients, dailyLimit, queueDelay }: VaultSettings) =>
    JSON.stringify([
      registry,
      [...new Set(packages.map(({ name, owner }) => `${owner} ${name}`))].sort(),
      token,
      [...new Set(recipients)].sort(),
      String(dailyLimit),
      queueDelay,
    ]);
  return text(a) === text(b);
}

export interface Subscription {
  policy: string;
  token: string;
  /** Every device the owner knows, the new one included. */
  signers: SignerId[];
  /** What the policy will be given. */
  settings: VaultSettings;
  /** The rule that carries the policy, `MAIN_RULE` if left out. */
  rule?: number;
}

export const isSameSigner = (a: SignerId, b: SignerId) => compareSigners(a, b) === 0;

/**
 * Call this before an account subscribes. Whoever signs also chooses the rule that the account
 * applies, and a policy guards only the rule it is on.
 *
 * Every other rule counts as a way around the policy, unless it needs two devices that the owner
 * knows, or carries the policy with the same settings for devices that the owner knows. Then it
 * throws `OpenRules`. `UnknownDevices` means that the main rule itself lists a stranger. A plain
 * error means that not every rule could be read.
 */
export async function checkOtherRules(
  server: Server,
  account: string,
  { policy, token, signers, settings, rule: main = MAIN_RULE }: Subscription,
): Promise<void> {
  const { rules, latestLedger } = await readRules(server, account);
  const isStranger = (signer: SignerId) => !signers.some((known) => isSameSigner(known, signer));

  // `null` stands for a rule that is no way around the policy.
  const judge = async (rule: AccountRule): Promise<{ certain: boolean } | null> => {
    const { kind, target, validUntil, policies } = rule;
    if (validUntil !== null && validUntil < latestLedger) return null;
    const strangers = rule.signers.some(isStranger);
    if (policies.includes(policy)) {
      const stored = await readSettings(server, policy, account, rule.id);
      return !strangers && stored && sameSettings(stored, settings) ? null : { certain: true };
    }
    if (!strangers) {
      if (DEPLOYMENTS.includes(kind)) return null;
      // Without a policy, every signer of the rule has to sign.
      if (policies.length === 0 && rule.signers.length >= 2) return null;
    }
    // Through the account or the policy, one key would first lift the protection.
    const pays = kind === "Default" || (target !== null && [token, account, policy].includes(target));
    return { certain: pays && policies.length === 0 };
  };
  const unknown = rules.find(({ id }) => id === main)?.signers.filter(isStranger);
  if (!unknown) throw new Error(`${account} has no rule ${main}`);
  if (unknown.length) throw new UnknownDevices(unknown);
  const verdicts = await Promise.all(rules.map((rule) => (rule.id === main ? null : judge(rule))));
  const open = rules.flatMap(({ id, name }, i) => (verdicts[i] ? [{ id, name, ...verdicts[i] }] : []));
  if (open.length) throw new OpenRules(open);
}

/**
 * Closes the rules that `checkOtherRules` finds, and returns once none is left.
 *
 * `agree` shows them to the account's owner. `close` sends `removeRule` with both devices. Without
 * a yes, or if one of the rules cannot be judged, nothing is closed and `OpenRules` is thrown.
 */
export async function closeOpenRules(
  server: Server,
  account: string,
  watched: Subscription,
  steps: {
    agree: (rules: OpenRule[]) => boolean | Promise<boolean>;
    close: (id: number) => Promise<unknown>;
  },
): Promise<void> {
  try {
    return await checkOtherRules(server, account, watched);
  } catch (error) {
    if (!(error instanceof OpenRules) || error.rules.some(({ certain }) => !certain)) throw error;
    if (!(await steps.agree(error.rules))) throw error;
    // One after another: each is a transaction of its own that both devices sign.
    for (const { id } of error.rules) await steps.close(id);
  }
  await checkOtherRules(server, account, watched);
}
