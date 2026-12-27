import { nativeToScVal } from "@stellar/stellar-sdk/base";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { readEntries, readInstance, variant } from "./ledger-entries.js";
import { MAIN_RULE } from "./vault.js";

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
      return `rule ${id} "${name}" ${certain ? "allows it" : "may allow it"} with one key`;
    });
    super(
      `The policy could be avoided: ${list.join(", ")}. ` +
        "Remove such a rule or give it the policy too, then subscribe again",
    );
    this.name = "OpenRules";
  }
}

interface StoredRule {
  name: string;
  /** The kind, and what it is for. */
  context_type: [string, ...unknown[]];
  valid_until: number | null | undefined;
  signer_ids: number[];
  policy_ids: number[];
}

/** Rules of these kinds only deploy contracts. A payment made by a deployment needs its own rule. */
const DEPLOYMENTS = ["CreateContract", "CreateContractExternalRef"];

const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

/**
 * Call this before an account subscribes. Whoever signs also chooses the rule that the account
 * applies, and a policy guards only the rule it is on.
 *
 * Throws `OpenRules` if one key could pay through a rule other than `MAIN_RULE`, or might. A plain
 * error means that not every rule could be read.
 */
export async function checkOtherRules(
  server: Server,
  account: string,
  { policy, token }: { policy: string; token: string },
): Promise<void> {
  const instance = await readInstance(server, account);
  const nextId = instance?.get("NextId") as number | undefined;
  if (!instance || !nextId) throw new Error(`${account} is not an OpenZeppelin smart account`);

  const ids = Array.from({ length: nextId }, (_, id) => id);
  const keys = ids.map((id) => variant("ContextRuleData", u32(id)));
  const stored = (await readEntries(server, account, keys)) as (StoredRule | undefined)[];
  // Numbers of removed rules have no entry. Neither may one that the network has archived.
  const found = stored.filter(Boolean).length;
  const count = instance.get("Count");
  if (found !== count) throw new Error(`Only ${found} of ${count} rules of ${account} can be read`);

  const policyIds = [...new Set(stored.flatMap((rule) => rule?.policy_ids ?? []))];
  const policies = (await readEntries(
    server,
    account,
    policyIds.map((id) => variant("PolicyData", u32(id))),
  )) as ({ policy: string } | undefined)[];
  const guardId = policyIds[policies.findIndex((entry) => entry?.policy === policy)];

  // `null` stands for a rule that is no way around the policy.
  const judge = (rule: StoredRule): { certain: boolean } | null => {
    const [kind, target] = rule.context_type;
    if (rule.valid_until != null && rule.valid_until < instance.latestLedger) return null;
    if (guardId !== undefined && rule.policy_ids.includes(guardId)) return null;
    if (DEPLOYMENTS.includes(kind)) return null;
    // Without a policy, every signer of the rule has to sign.
    if (rule.policy_ids.length === 0 && rule.signer_ids.length >= 2) return null;
    // Through the account or the policy, one key would first lift the protection.
    const pays = kind === "Default" || [token, account, policy].includes(String(target));
    return { certain: pays && rule.policy_ids.length === 0 };
  };
  const open = stored.flatMap((rule, id) => {
    const verdict = rule && id !== MAIN_RULE && judge(rule);
    return verdict ? [{ id, name: String(rule.name), ...verdict }] : [];
  });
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
  watched: { policy: string; token: string },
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
