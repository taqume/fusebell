import "./style.css";
import { ALLOWED_ORIGINS, POLICY } from "./config.js";
import { Refusal, languageOf, localAmount, translate, type Message } from "./language.js";
import { readOrder, type Approval } from "./order.js";
import { approvalDigest, decodeRequest } from "./xdr.js";

/**
 * Talks to the site that opened this window:
 *   in   { type: "create" }                          register a passkey
 *   in   { type: "sign", preimage, credentialId }    approve one request
 *   out  { type: "ready" | "created" | "signed" | "refused", ... }
 * Its address says in which language, for example `?lang=tr`.
 */

const main = document.querySelector("main")!;
const opener = window.opener as Window | null;
let busy = false;

const language = languageOf(new URLSearchParams(location.search).get("lang"));
const t = (message: Message, values?: Record<string, string | number>) =>
  translate(language, message, values);

document.documentElement.lang = language;
document.title = t("Fusebell approvals");
document.querySelector("header")!.textContent = t("Fusebell approvals");
document.querySelector("h1")!.textContent = t("Waiting for the request");

/** Builds an element. Text always goes in as text, never as markup. */
function element(tag: string, text = "", className = ""): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label: string, className: string, onClick: () => void): HTMLElement {
  const node = element("button", label, className) as HTMLButtonElement;
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function show(...nodes: HTMLElement[]): void {
  main.replaceChildren(...nodes);
  main.querySelector<HTMLElement>("h1")?.focus();
}

function heading(text: string): HTMLElement {
  const node = element("h1", text);
  node.tabIndex = -1;
  return node;
}

function facts(rows: [string, string, string?][]): HTMLElement {
  const list = element("dl");
  for (const [term, text, className] of rows) {
    const row = element("div");
    row.append(element("dt", term), element("dd", text, className));
    list.append(row);
  }
  return list;
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== opener || !ALLOWED_ORIGINS.includes(event.origin) || busy) return;
  const reply = (message: object) => opener!.postMessage(message, event.origin);
  const request = event.data as { type?: unknown; preimage?: unknown; credentialId?: unknown };
  if (request?.type === "create") askToCreate(event.origin, reply);
  if (
    request?.type === "sign" &&
    request.preimage instanceof Uint8Array &&
    request.credentialId instanceof Uint8Array
  ) {
    askToSign(event.origin, request.preimage, request.credentialId, reply);
  }
});

if (opener) {
  // The opener's origin is unknown here. The message says nothing but "ready".
  for (const origin of ALLOWED_ORIGINS) opener.postMessage({ type: "ready" }, origin);
} else {
  show(
    heading(t("Nothing to approve")),
    element("p", t("This page opens by itself when a vault needs its second device.")),
  );
}

type Reply = (message: object) => void;

/** The page explains its own refusals in the visitor's language, and passes other errors on. */
const explain = (error: unknown) =>
  error instanceof Refusal ? t(error.text, error.values) : (error as Error).message;

function askToCreate(origin: string, reply: Reply): void {
  busy = true;
  show(
    heading(t("Create the second device")),
    element(
      "p",
      t("Your passkey approves what one device may not do alone in your vault. It works only on this site."),
    ),
    facts([[t("Asked by"), origin]]),
    actions(t("Create passkey"), reply, async () => {
      const credential = (await navigator.credentials.create({
        publicKey: {
          rp: { name: "Fusebell approvals", id: location.hostname },
          user: {
            id: crypto.getRandomValues(new Uint8Array(16)),
            name: "Fusebell vault on testnet",
            displayName: "Fusebell vault on testnet",
          },
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
        },
      })) as PublicKeyCredential;
      const response = credential.response as AuthenticatorAttestationResponse;
      const publicKey = response.getPublicKey();
      if (!publicKey) throw new Refusal("this device uses a key type Stellar cannot check");
      return {
        type: "created",
        publicKey: new Uint8Array(publicKey),
        credentialId: new Uint8Array(credential.rawId),
      };
    }),
  );
}

function askToSign(
  origin: string,
  preimage: Uint8Array,
  credentialId: Uint8Array,
  reply: Reply,
): void {
  busy = true;
  let approval: Approval;
  try {
    approval = readOrder(decodeRequest(preimage), POLICY);
  } catch (error) {
    const reason = explain(error);
    reply({ type: "refused", reason });
    show(
      heading(t("Refused")),
      element("p", t("{reason}. Nothing was signed.", { reason })),
      button(t("Close"), "secondary", () => window.close()),
    );
    return;
  }
  show(
    ...describe(approval),
    facts([
      [t("From vault"), approval.vault, "address"],
      [t("Network"), "Stellar testnet"],
      [t("Valid until"), `ledger ${approval.expirationLedger}`],
      [t("Asked by"), origin],
    ]),
    actions(t("Approve with passkey"), reply, async () => {
      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: Uint8Array.from(await approvalDigest(preimage, approval.vault)),
          rpId: location.hostname,
          userVerification: "required",
          allowCredentials: [{ type: "public-key", id: Uint8Array.from(credentialId) }],
        },
      })) as PublicKeyCredential;
      const response = assertion.response as AuthenticatorAssertionResponse;
      return {
        type: "signed",
        authenticatorData: new Uint8Array(response.authenticatorData),
        clientDataJSON: new Uint8Array(response.clientDataJSON),
        signature: new Uint8Array(response.signature),
      };
    }),
  );
}

function describe({ order }: Approval): HTMLElement[] {
  switch (order.kind) {
    case "pay":
      return [
        heading(t("Pay {amount} test XLM", { amount: localAmount(language, order.amount) })),
        facts([[t("To"), order.to, "address"]]),
        element("p", t("Compare the whole address with the one your recipient gave you.")),
      ];
    case "queue":
      return [
        heading(t("Announce a payment of {amount}", { amount: localAmount(language, order.amount) })),
        facts([[t("To"), order.to, "address"]]),
        // The request names no token. The vault's own settings do.
        element(
          "p",
          t("The amount is in your vault's token, read with seven decimals. After the waiting time, one device can send it."),
        ),
      ];
    case "cancel":
      return [
        heading(t("Cancel the waiting payment of {amount}", { amount: localAmount(language, order.amount) })),
        facts([[t("Was meant for"), order.to, "address"]]),
        element(
          "p",
          t("Nothing is paid. The payment leaves the queue, and one device can no longer send it. The amount is in your vault's token, read with seven decimals."),
        ),
      ];
    case "save":
      return [
        heading(t("Save a recipient")),
        facts([[t("Recipient"), order.to, "address"]]),
        element(
          "p",
          t("From now on, one device can pay this address any amount, even during an incident."),
        ),
      ];
    case "unlock":
      return [
        heading(t("Unlock the vault and cancel what waits")),
        // The approval is worthless after another incident.
        facts([[t("Incidents so far"), String(order.incidents)]]),
        element(
          "p",
          t("Every payment that waits in the vault's queue is cancelled. If an incident locked the vault, one device can pay new recipients again. Stellar refuses this while an incident is open."),
        ),
      ];
  }
}

function actions(label: string, reply: Reply, run: () => Promise<object>): HTMLElement {
  const row = element("div", "", "actions");
  const problem = element("p", "", "problem");
  problem.setAttribute("role", "alert");
  const approve = button(label, "primary", async () => {
    problem.textContent = "";
    (approve as HTMLButtonElement).disabled = true;
    try {
      reply(await run());
      window.close();
    } catch (error) {
      // The browser gives the same error for a cancelled prompt and a missing passkey.
      problem.textContent =
        (error as Error).name === "NotAllowedError"
          ? t("The passkey was not used. Try again, or reject the request.")
          : t("The passkey failed: {reason}", { reason: explain(error) });
      (approve as HTMLButtonElement).disabled = false;
    }
  });
  const reject = button(t("Reject"), "secondary", () => {
    reply({ type: "refused", reason: t("Rejected on the approval page") });
    window.close();
  });
  row.append(approve, reject, problem);
  return row;
}
