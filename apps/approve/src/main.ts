import "./style.css";
import { ALLOWED_ORIGINS, DEVICE_VERIFIER, PASSKEY_VERIFIER, POLICY, REGISTRIES } from "./config.js";
import {
  LANGUAGES,
  Refusal,
  chooseLanguage,
  translate,
  type Language,
  type Message,
} from "./language.js";
import { readRule, secondsLeft, type Rule } from "./ledger.js";
import {
  minutesSinceSame,
  passkeyName,
  rememberApproval,
  rememberPasskey,
  storeLanguage,
  storedLanguage,
} from "./memory.js";
import { hex, readOrder, type Approval, type Device, type Order, type WatchedPackage } from "./order.js";
import { approvalDigest, decodeRequest, sha256 } from "./xdr.js";

/**
 * Talks to the site that opened this window:
 *   in   { type: "create", exclude? }                      register a passkey, not on these devices
 *   in   { type: "sign", preimage, credentialId, rule? }   approve one request, or test a device
 *   out  { type: "ready" | "created" | "signed" | "refused", ... }
 * It says "ready" after every load, so a reloaded window gets its request again.
 */

const main = document.querySelector("main")!;
const opener = window.opener as Window | null;
let busy = false;
let clock = 0;

const language = chooseLanguage(storedLanguage(), navigator.languages);
const t = (message: Message, values?: Record<string, string | number>) =>
  translate(language, message, values);

document.documentElement.lang = language;
document.title = t("Fusebell approvals");
document.querySelector("#name")!.textContent = t("Fusebell approvals");
document.querySelector("header")!.append(languageSwitch());
document.querySelector("h1")!.textContent = t("Waiting for the request");

function languageSwitch(): HTMLElement {
  const select = document.createElement("select");
  select.setAttribute("aria-label", t("Language"));
  for (const [value, name] of Object.entries(LANGUAGES)) {
    select.append(new Option(name, value, false, value === language));
  }
  select.addEventListener("change", () => {
    storeLanguage(select.value as Language);
    location.reload();
  });
  return select;
}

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
  clearInterval(clock);
  main.replaceChildren(...nodes);
  main.querySelector<HTMLElement>("h1")?.focus();
}

function heading(text: string): HTMLElement {
  const node = element("h1", text);
  node.tabIndex = -1;
  return node;
}

/** A row with "address" holds something to compare letter by letter. Others take one line. */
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
  const request = event.data as Partial<Record<string, unknown>>;
  if (request?.type === "create") {
    const { exclude } = request;
    askToCreate(event.origin, Array.isArray(exclude) ? exclude.filter(isBytes) : [], reply);
  }
  if (request?.type === "sign" && isBytes(request.preimage) && isBytes(request.credentialId)) {
    const { preimage, credentialId, rule } = request;
    void askToSign({
      origin: event.origin,
      preimage,
      credentialId,
      rule: Number.isInteger(rule) ? Number(rule) : 0,
      reply,
    });
  }
});

const isBytes = (value: unknown): value is Uint8Array => value instanceof Uint8Array;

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

function askToCreate(origin: string, exclude: Uint8Array[], reply: Reply): void {
  busy = true;
  show(
    heading(t("Create the second device")),
    element(
      "p",
      t("Your passkey approves what one device may not do alone in your vault. It works only on this site."),
    ),
    facts([[t("Asked by"), origin]]),
    actions(t("Create passkey"), reply, () => createPasskey(exclude, reply)),
  );
}

/** Returns the answer for the site, or null if the visitor has to decide first. */
async function createPasskey(
  exclude: Uint8Array[],
  reply: Reply,
  attachment?: AuthenticatorAttachment,
): Promise<object | null> {
  // With seconds, because a backup is often made in the same minute.
  const time = new Date().toLocaleString(language, { dateStyle: "medium", timeStyle: "medium" });
  // Password managers list passkeys by this name. Equal names would invite deleting the wrong one.
  const name = t("Fusebell vault, {time}", { time });
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Fusebell approvals", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      excludeCredentials: exclude.map((id) => ({ type: "public-key", id: Uint8Array.from(id) })),
      authenticatorSelection: {
        userVerification: "required",
        residentKey: "preferred",
        ...(attachment && { authenticatorAttachment: attachment }),
      },
    },
  })) as PublicKeyCredential;
  const response = credential.response as AuthenticatorAttestationResponse;
  const publicKey = response.getPublicKey();
  if (!publicKey) throw new Refusal("this device uses a key type Stellar cannot check");
  const credentialId = new Uint8Array(credential.rawId);
  rememberPasskey(credentialId, name);
  const created = { type: "created", publicKey: new Uint8Array(publicKey), credentialId, name };
  if (credential.authenticatorAttachment !== "platform") return created;

  const keep = button(t("Keep this one"), "secondary", () => {
    reply(created);
    window.close();
  });
  show(
    heading(t("Your passkey is on this device")),
    element(
      "p",
      t("Whoever steals or hacks this device may hold both keys of your vault. A phone or a security key is a better second device."),
    ),
    element("p", t("Its name is {name}.", { name })),
    actions(t("Use another device"), reply, () => createPasskey(exclude, reply, "cross-platform"), keep),
  );
  return null;
}

interface Request {
  origin: string;
  preimage: Uint8Array;
  credentialId: Uint8Array;
  rule: number;
  reply: Reply;
}

async function askToSign(request: Request): Promise<void> {
  busy = true;
  const { origin, preimage, credentialId, rule, reply } = request;
  if (isDeviceTest(preimage)) {
    show(
      heading(t("Test the new device")),
      element("p", t("Nothing is paid and nothing changes. The signature only shows that this passkey works.")),
      facts([[t("Asked by"), origin]]),
      actions(t("Sign the test"), reply, async () => usePasskey(await sha256(preimage), credentialId)),
    );
    return;
  }
  let approval: Approval;
  let onLedger: Rule;
  let seconds: number;
  try {
    approval = readOrder(decodeRequest(preimage), POLICY, rule);
    show(heading(t("Checking the request")));
    try {
      onLedger = await readRule(approval.vault, rule);
    } catch (error) {
      return showUnchecked(request, error);
    }
    seconds = secondsLeft(approval.expirationLedger, onLedger.latestLedger);
    showOrder(request, approval, onLedger, seconds);
  } catch (error) {
    const reason = explain(error);
    reply({ type: "refused", reason });
    show(
      heading(t("Refused")),
      element("p", t("{reason}. Nothing was signed.", { reason })),
      button(t("Close"), "secondary", () => window.close()),
    );
  }
}

/** Without the ledger, the page cannot tell for how long a signature would be worth something. */
function showUnchecked(request: Request, error: unknown): void {
  const row = element("div", "", "actions");
  row.append(
    button(t("Try again"), "primary", () => void askToSign(request)),
    rejectButton(request.reply),
  );
  show(
    heading(t("The request cannot be checked")),
    element("p", t("{reason}. Nothing was signed.", { reason: explain(error) })),
    row,
  );
}

function showOrder(request: Request, approval: Approval, onLedger: Rule, seconds: number): void {
  const { origin, preimage, credentialId, rule, reply } = request;
  const { order, vault } = approval;
  const until = Date.now() + seconds * 1_000;
  const details = facts([
    [t("From vault"), vault, "address"],
    ...(rule === 0 ? [] : [[t("Rule of the account"), String(rule)] as [string, string]]),
    [t("Network"), "Stellar testnet"],
    [t("Valid for"), "", "left"],
    [t("Asked by"), origin],
  ]);
  const minutes = minutesSinceSame(vault, order);
  const repeated =
    minutes === null
      ? []
      : [
          element(
            "p",
            minutes === 0
              ? t("You approved the same payment less than a minute ago. If both arrive, both are paid.")
              : t("You approved the same payment {minutes} minutes ago. If both arrive, both are paid.", { minutes }),
            "warning",
          ),
        ];
  const row = actions(t("Approve with passkey"), reply, async () => {
    const digest = await approvalDigest(preimage, vault, rule);
    const signed = await usePasskey(digest, credentialId);
    // The visitor may have looked at the prompt for long.
    if (Date.now() >= until) throw new Refusal("The time for this request is over");
    rememberApproval(vault, order);
    return signed;
  });
  show(...describe(order, onLedger, credentialId), ...repeated, details, row);

  const left = details.querySelector(".left")!;
  const count = () => {
    const minutes = Math.round((until - Date.now()) / 60_000);
    left.textContent = minutes < 1 ? t("less than a minute") : t("about {minutes} minutes", { minutes });
    if (Date.now() < until) return;
    clearInterval(clock);
    left.textContent = t("The time for this request is over");
    row.querySelector<HTMLButtonElement>(".primary")!.disabled = true;
  };
  clock = window.setInterval(count, 1_000);
  count();
}

/** What `testSigner` in our library lets a new device sign. No account takes this for an order. */
const DEVICE_TEST = /^Fusebell device test [0-9a-f]{64}$/;
const isDeviceTest = (data: Uint8Array) =>
  data.length < 100 && DEVICE_TEST.test(String.fromCharCode(...data));

async function usePasskey(challenge: Uint8Array, credentialId: Uint8Array): Promise<object> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: Uint8Array.from(challenge),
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
}

const compareAddress = () =>
  element("p", t("Compare the whole address with the one your recipient gave you."));

function describe(order: Order, { devices }: Rule, credentialId: Uint8Array): HTMLElement[] {
  switch (order.kind) {
    case "pay":
      return [
        heading(t("Pay {amount} test XLM", { amount: order.amount })),
        facts([[t("To"), order.to, "address"]]),
        compareAddress(),
      ];
    case "queue":
      return [
        heading(t("Announce a payment of {amount}", { amount: order.amount })),
        facts([[t("To"), order.to, "address"]]),
        compareAddress(),
        // The request names no token. The vault's own settings do.
        element(
          "p",
          t("The amount is in your vault's token, read with seven decimals. After the waiting time, one device can send it."),
        ),
      ];
    case "cancel":
      return [
        heading(t("Cancel the waiting payment of {amount}", { amount: order.amount })),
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
        compareAddress(),
        element(
          "p",
          t("From now on, one device can pay this address any amount, even during an incident."),
        ),
      ];
    case "forget":
      return [
        heading(t("Forget a saved recipient")),
        facts([[t("Recipient"), order.to, "address"]]),
        element("p", t("Payments to this address count against the daily limit again.")),
      ];
    case "limit":
      return [
        heading(t("Set the daily limit to {amount}", { amount: order.amount })),
        element(
          "p",
          t("One device can send this much to new recipients within 24 hours. The amount is in your vault's token, read with seven decimals."),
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
    case "packages":
      return [
        heading(t("Change what the vault follows")),
        facts(watched(order)),
        ...registryWarning(order.registry),
        element("p", t("The vault locks when one of these packages has an incident, and no longer for others.")),
      ];
    case "add":
      return [
        heading(t("Add a device to the vault")),
        facts([...deviceFacts(order.device), [t("Devices afterwards"), String(devices.size + 1)]]),
        ...verifierWarning(order.device),
        element("p", t("From now on, this device counts like yours: together with one other it can do everything.")),
      ];
    case "remove": {
      const device = devices.get(order.signerId);
      if (!device) throw new Refusal("The account does not know this device");
      const isOwn = device.kind === "key" && hex(credentialIn(device.key)) === hex(credentialId);
      return [
        heading(t("Remove a device from the vault")),
        facts([...deviceFacts(device), [t("Devices afterwards"), String(devices.size - 1)]]),
        ...(isOwn ? [element("p", t("This is the passkey you approve with."), "warning")] : []),
        element("p", t("This device can no longer sign for the vault.")),
      ];
    }
    case "subscribe": {
      const { limit, delay, recipients, registry } = order;
      const time =
        delay % 3_600n === 0n
          ? t("{count} hours", { count: String(delay / 3_600n) })
          : t("{count} seconds", { count: String(delay) });
      return [
        heading(t("Protect this account with Fusebell")),
        element(
          "p",
          t("One device pays saved recipients any amount, and others up to the daily limit. For everything else both devices sign."),
        ),
        facts([
          [t("Daily limit"), `${limit} test XLM`],
          [t("Waiting time of larger payments"), time],
          ...recipients.map((to): [string, string, string] => [t("Saved recipient"), to, "address"]),
          ...watched(order),
        ]),
        ...registryWarning(registry),
      ];
    }
  }
}

function watched({ registry, packages }: { registry: string; packages: WatchedPackage[] }) {
  return [
    ...packages.map(({ name, owner }): [string, string, string] => [
      t("Package"),
      t("{name}, team {owner}", { name, owner }),
      "address",
    ]),
    REGISTRIES.includes(registry)
      ? ([t("Registry"), t("Fusebell's registry")] as [string, string])
      : ([t("Registry"), registry, "address"] as [string, string, string]),
  ];
}

const registryWarning = (registry: string) =>
  REGISTRIES.includes(registry)
    ? []
    : [
        element(
          "p",
          t("This page does not know this registry. Incidents that Fusebell's registry learns of would not lock the vault."),
          "warning",
        ),
      ];

/** Bytes of an uncompressed P-256 key. A passkey's number follows them. */
const POINT = 65;
const credentialIn = (key: Uint8Array) => key.slice(POINT);

/** A device by what it signs with. The number that the account gave it says nothing to its owner. */
function deviceFacts(device: Device): [string, string, string?][] {
  if (device.kind === "account") return [[t("Stellar account"), device.address, "address"]];
  const { verifier, key } = device;
  if (verifier === PASSKEY_VERIFIER && key.length > POINT) {
    const name = passkeyName(credentialIn(key)) ?? t("Passkey of this site");
    // Half of the point is enough: whoever has the key of one half has it of the other.
    return [[t("Device"), name], [t("Key"), hex(key.slice(1, 33)), "address"]];
  }
  return [
    [t("Device"), verifier === DEVICE_VERIFIER ? t("Ed25519 key") : t("Key")],
    [t("Key"), hex(key), "address"],
    ...(verifier === DEVICE_VERIFIER
      ? []
      : [[t("Checked by contract"), verifier, "address"] as [string, string, string]]),
  ];
}

function verifierWarning(device: Device): HTMLElement[] {
  if (device.kind === "account" || [PASSKEY_VERIFIER, DEVICE_VERIFIER].includes(device.verifier)) return [];
  const text = t("This page does not know the contract that checks this device's signatures.");
  return [element("p", text, "warning")];
}

function rejectButton(reply: Reply): HTMLElement {
  return button(t("Reject"), "secondary", () => {
    reply({ type: "refused", reason: t("Rejected on the approval page") });
    window.close();
  });
}

/** `run` returns the answer for the site, or null if it has shown another question. */
function actions(
  label: string,
  reply: Reply,
  run: () => Promise<object | null>,
  other = rejectButton(reply),
): HTMLElement {
  const row = element("div", "", "actions");
  const problem = element("p", "", "problem");
  problem.setAttribute("role", "alert");
  const approve = button(label, "primary", async () => {
    problem.textContent = "";
    (approve as HTMLButtonElement).disabled = true;
    try {
      const answer = await run();
      if (!answer) return;
      reply(answer);
      window.close();
    } catch (error) {
      problem.textContent = problemOf(error as Error);
      (approve as HTMLButtonElement).disabled = false;
    }
  });
  row.append(problem, approve, other);
  return row;
}

function problemOf(error: Error): string {
  switch (error.name) {
    // The browser gives the same error for a cancelled prompt and a missing passkey.
    case "NotAllowedError":
      return t("The passkey was not used. Try again, or reject the request.");
    case "InvalidStateError":
      return t("This device already holds a passkey of the vault. Use another one.");
    default:
      return t("The passkey failed: {reason}", { reason: explain(error) });
  }
}
