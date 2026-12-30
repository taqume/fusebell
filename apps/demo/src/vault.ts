import { actionButton, type Action, type Show } from "./action.js";
import { openApproval, startApprovals, type ApprovalWindow, type Approve } from "./approval.js";
import { addressLink, get, make, transactionLink } from "./dom.js";
import { amount, follow, say, type Message } from "./language.js";
import type { HackStep } from "./vault-live.js";
import {
  forgetVault,
  storedVault,
  usableDevices,
  type Device,
  type Vault,
} from "./vault-store.js";
import { showWaiting } from "./waiting.js";

/** Guides through a vault with the visitor's own keys, in four steps. Everything else is under "More". */

const load = () => import("./vault-live.js");
const PASSKEY_WAITS: Message = "Next, approve with your passkey {name}.";

let first: Device | null = null;
let second: Device | null = null;
let backup: Device | null = null;
let vault: Vault | null = null;

// ---- The account at the side ----

type Line = "first" | "second" | "backup" | "limit" | "package" | "balance";

/** Fills in a line of the vault's account. */
function show(line: Line, text: Node, state = "known"): void {
  // A new element, so that a change is seen as well.
  const old = get(`#own-${line}`);
  const value = make(old.localName as "b" | "dd", { id: old.id, className: state }, text);
  old.replaceWith(value);
}

function describe(device: Device): Node {
  if (device.kind === "passkey") return document.createTextNode(device.name);
  return device.wallet === "varial" ? document.createTextNode("Varial") : say("Trial key of this tab");
}

function showDevices(): void {
  const lines = ["first", "second", "backup"] as const;
  for (const [i, line] of lines.entries()) {
    const device = vault!.devices[i];
    if (!device) show(line, say("None"), "");
    else if (usableDevices(vault!).includes(device)) show(line, describe(device));
    else show(line, say("Its key was in a tab that is closed"), "known alarm");
  }
}

/** Reads the account from the ledger, which knows best. */
async function refresh() {
  const state = await (await load()).readState(vault!);
  showDevices();
  show("balance", follow(() => amount(state.balance)));
  show("limit", state.locked ? say("Locked") : say("100 a day"), state.locked ? "known alarm" : "known");
  const hacked: Message = state.open ? "@nx/devkit: hacked" : "@nx/devkit: closed again";
  show("package", state.locked ? say(hacked) : say("@nx/devkit: quiet"), state.open ? "known alarm" : "known");
  return state;
}

// ---- The steps ----

const steps: { item: HTMLElement; title: HTMLElement; buttons: HTMLButtonElement[]; result: HTMLElement }[] = [];
const [FIRST, SECOND, HACK, UNLOCK] = [0, 1, 2, 3] as const;

/** Opens one step and closes the others. What came out of a finished one stays readable. */
function openStep(step: number): void {
  for (const [i, { item, title }] of steps.entries()) {
    item.toggleAttribute("data-open", i === step);
    title.ariaExpanded = String(i === step);
  }
}

/** Finishes all steps before this one and opens it. */
function goTo(step: number): void {
  for (const { item } of steps.slice(0, step)) item.toggleAttribute("data-done", true);
  // The vault and its backup need the passkey first.
  const { buttons } = steps[step]!;
  for (const button of step === SECOND ? buttons.slice(0, 1) : buttons) button.disabled = false;
  openStep(step);
}

/** The next title gets the keyboard, unless the visitor has gone somewhere else meanwhile. */
function goOn(step: number): void {
  const { item, buttons } = steps[step - 1]!;
  const stayed = document.activeElement === document.body || item.contains(document.activeElement);
  // A finished vault keeps its devices.
  if (step === HACK) for (const button of [...steps[FIRST]!.buttons, ...buttons]) button.disabled = true;
  goTo(step);
  if (stayed) steps[step]!.title.focus({ preventScroll: true });
}

const newResult = () => {
  const result = make("div", { className: "result", tabIndex: -1 });
  result.setAttribute("role", "status");
  return result;
};

function addStep(title: Message, body: (Node | string)[], actions: Action[], ...below: Node[]): void {
  const result = newResult();
  const buttons = actions.map((action) => actionButton(action, result));
  for (const button of buttons) button.disabled = true;
  const own = steps.length;
  const heading = make("button", { type: "button", className: "step-title" }, `${own + 1}. `, say(title));
  heading.addEventListener("click", () => openStep(own));
  const row = make("div", { className: "buttons" }, ...buttons);
  const item = make(
    "li",
    {},
    make("h4", {}, heading),
    make("div", { className: "fold" }, make("div", {}, ...body, row, ...below)),
    result,
  );
  steps.push({ item, title: heading, buttons, result });
  get("#vault-steps").append(item);
}

const text = (message: Message) => make("p", {}, say(message));

/** Shows a button and opens the next approval window in its click. */
function nextClick(display: Show) {
  return (name: string) =>
    new Promise<ApprovalWindow>((resolve, reject) => {
      const button = make("button", { type: "button" }, say("Open the approval page"));
      button.addEventListener("click", () => {
        try {
          resolve(openApproval());
          display(say("Working. This can take half a minute."));
        } catch (error) {
          reject(error);
        }
      });
      display(make("p", {}, say(PASSKEY_WAITS, { name })), make("div", { className: "buttons" }, button));
      button.focus({ preventScroll: true });
    });
}

/** Runs an order that `count` devices sign, and reads the account again whatever came of it. */
async function withDevices<T>(count: number, display: Show, run: (approve: Approve) => Promise<T>): Promise<T> {
  const signers = usableDevices(vault!).slice(0, count);
  const approvals = startApprovals(
    signers.length === count && signers.some(({ kind }) => kind === "passkey"),
    nextClick(display),
  );
  try {
    return await run(approvals.approve);
  } finally {
    approvals.close();
    await refresh().catch(() => {});
  }
}

const createPasskey = async (others: Device[]): Promise<Device> => {
  const exclude = others.flatMap((device) =>
    device.kind === "passkey" ? [Uint8Array.from(device.credentialId)] : [],
  );
  const { publicKey, credentialId, name } = await openApproval().create(exclude);
  return { kind: "passkey", publicKey: [...publicKey], credentialId: [...credentialId], name };
};

/** The two addresses that the buttons pay. The approval page shows them again. */
function recipients(...names: ("saved" | "someone")[]): HTMLElement {
  const list = make("dl", { className: "recipients" });
  for (const name of names) {
    const term: Message = name === "saved" ? "Saved recipient" : "Someone new";
    const value = make("dd", {});
    value.dataset.recipient = name;
    list.append(make("div", {}, make("dt", {}, say(term)), value));
  }
  return list;
}

/** The vault is there, new or from an earlier visit. */
function showVault(): void {
  for (const place of document.querySelectorAll<HTMLElement>("[data-recipient]")) {
    place.replaceChildren(addressLink(vault![place.dataset.recipient as "saved" | "someone"]));
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("#vault-more [data-action]")) {
    button.disabled = false;
  }
  get("#vault-more").hidden = false;
  showLost();
}

function startSteps(): void {
  const chosen = async (device: Device) => {
    first = device;
    show("first", describe(device));
    return [say("First device:"), " ", addressLink((device as Extract<Device, { kind: "account" }>).address)];
  };
  addStep(
    "Pick your first key",
    [text("This key pays small amounts alone. Varial signs with your own Stellar key, set to Test Net, and none of your money moves. A trial key needs no wallet and lives only in this tab.")],
    [
      { label: "Connect Varial", run: async () => chosen(await (await load()).connectVarial()), done: () => goOn(SECOND) },
      {
        label: "Use a trial key",
        run: async () => chosen((await load()).makeTrialKey()),
        done: () => goOn(SECOND),
      },
    ],
  );

  const others = () => steps[SECOND]!.buttons;
  addStep(
    "Add your second device",
    [
      text("A separate page opens and asks for your fingerprint, face or security key. Then build the vault: we put in 2,000 test XLM."),
      text("A backup is a third device. With it you can replace a lost one, and without it nobody can."),
    ],
    [
      {
        label: "Create passkey",
        run: async () => {
          second = await createPasskey([]);
          show("second", describe(second));
          return [say("Your second device is {name}.", { name: (second as { name: string }).name })];
        },
        done: () => {
          const [create, build, more] = others();
          create!.disabled = true;
          build!.disabled = more!.disabled = false;
          build!.focus({ preventScroll: true });
        },
      },
      {
        label: "Build the vault",
        run: async () => {
          // A vault that was begun keeps the devices it was begun with.
          others()[2]!.disabled = true;
          vault = await (await load()).buildVault([first!, second!, ...(backup ? [backup] : [])]);
          await refresh();
          return [say("Your vault:"), " ", addressLink(vault.address)];
        },
        done: () => {
          showVault();
          goOn(HACK);
        },
      },
      {
        label: "Add a backup first",
        run: async () => {
          backup = await createPasskey([second!]);
          show("backup", describe(backup));
          return [say("Your backup is {name}.", { name: (backup as { name: string }).name })];
        },
        done: () => {
          others()[2]!.disabled = true;
          others()[1]!.focus({ preventScroll: true });
        },
      },
    ],
  );
  addStep(
    "Hack the package",
    [
      text("Your vault follows the package @nx/devkit, in a record made for you alone. Report it as hacked, and see what a thief with your first key can still do."),
      recipients("someone", "saved"),
    ],
    [
      {
        label: "Report the hack",
        run: async (display) => {
          const lines = make("ul", { className: "outcome" });
          const lineOf = (step: HackStep): (Node | string)[] => {
            if (step.step === "refused") return [say("50 to someone new, one device: refused before sending.")];
            const message: Message =
              step.step === "hacked"
                ? "The incident is on Stellar."
                : "50 to the saved recipient, one device: paid.";
            return [say(message), " ", transactionLink(step.hash)];
          };
          const report = (step: HackStep) => {
            lines.append(make("li", {}, ...lineOf(step)));
            display(lines, say("Working. This can take half a minute."));
          };
          const { ours } = await (await load()).readState(vault!);
          await withDevices(ours ? 1 : 2, display, async (approve) =>
            (await load()).hackPackage(vault!, approve, report),
          );
          return [lines];
        },
        done: () => goOn(UNLOCK),
      },
    ],
  );

  const lostLink = make("button", { type: "button", className: "text-button" }, say("Lost a device?"));
  lostLink.addEventListener("click", openLost);
  addStep(
    "Unlock the vault",
    [
      text("The package's team closes the incident. Then both devices unlock the vault."),
      text("If a device was stolen, replace it first. Payments that it signed in advance would work again after the unlocking."),
    ],
    [
      {
        label: "Unlock with both devices",
        run: async (display) => {
          const hash = await withDevices(2, display, async (approve) =>
            (await load()).unlockVault(vault!, approve),
          );
          return [
            make("p", {}, say("Unlocked."), " ", transactionLink(hash)),
            make("p", { className: "closing" }, say("That is Fusebell: the stolen key alone reached nobody new, the rent was still paid, and you never lost control.")),
          ];
        },
        done: () => {
          steps[UNLOCK]!.item.toggleAttribute("data-done", true);
          // It can be played again. The next incident locks it again.
          for (const button of steps[HACK]!.buttons) button.disabled = false;
          steps[UNLOCK]!.result.focus({ preventScroll: true });
        },
      },
    ],
    lostLink,
  );
}

// ---- More ----

function addPart(title: Message, body: (Node | string)[], actions: Action[], ...below: Node[]): HTMLElement {
  const result = newResult();
  const buttons = actions.map((action) => actionButton(action, result));
  for (const button of buttons) button.disabled = true;
  const part = make(
    "section",
    {},
    make("h4", { tabIndex: -1 }, say(title)),
    ...body,
    make("div", { className: "buttons" }, ...buttons),
    result,
    ...below,
  );
  get("#vault-more > div").append(part);
  return part;
}

/** The new device of an exchange that has begun. A second try goes on with it. */
let fresh: { lost: Device; device: Device } | null = null;
const lostChoice = make("div", { className: "choices", role: "radiogroup" });
let lostPart: HTMLElement;

function openLost(): void {
  get<HTMLDetailsElement>("#vault-more").open = true;
  lostPart.scrollIntoView({ block: "center" });
  lostPart.querySelector("h4")!.focus({ preventScroll: true });
}

function showLost(): void {
  const { devices } = vault!;
  const usable = usableDevices(vault!);
  lostChoice.replaceChildren(
    ...devices.map((device, i) => {
      const input = make("input", { type: "radio", name: "lost", value: String(i) });
      // Most likely the one that is missing already.
      input.checked = usable.length === devices.length ? i === devices.length - 1 : !usable.includes(device);
      const place: Message = (["First device", "Second device", "Backup"] as const)[i] ?? "Backup";
      return make("label", {}, input, make("span", {}, say(place), ": ", describe(device)));
    }),
  );
}

function startMore(): void {
  const pay = (count: 1 | 2, name: "saved" | "someone") => async (display: Show) => {
    const hash = await withDevices(count, display, async (approve) =>
      (await load()).pay(vault!, vault![name], count, approve),
    );
    return [say("Paid 500 test XLM."), " ", transactionLink(hash)];
  };
  addPart(
    "Pay 500 test XLM",
    [
      text("This is above the daily limit, so someone new needs both devices. A saved recipient needs one."),
      recipients("saved", "someone"),
    ],
    [
      { label: "To the saved recipient, one device", run: pay(1, "saved") },
      { label: "To someone new, one device", run: pay(1, "someone") },
      { label: "To someone new, both devices", run: pay(2, "someone") },
    ],
  );

  const waiting = make("div", { className: "waiting-payments" });
  const queue = addPart(
    "Announce a larger payment",
    [text("One device may announce 500 to someone new. It waits 24 hours, so the owner can take it back.")],
    [
      {
        label: "Announce 500, one device",
        run: async (display) => {
          const hash = await withDevices(1, display, async (approve) => (await load()).queue(vault!, approve));
          await showWaiting(vault!, waiting, queue.querySelector(".result")!, withDevices);
          return [say("Announced. Nothing is paid yet."), " ", transactionLink(hash)];
        },
      },
      {
        label: "Read the list",
        run: async () => {
          await showWaiting(vault!, waiting, queue.querySelector(".result")!, withDevices);
          return waiting.childNodes.length ? [] : [say("Nothing waits.")];
        },
      },
    ],
    waiting,
  );

  lostPart = addPart(
    "Replace a lost device",
    [
      text("The two devices that are left add a new one, then remove the lost one. This works while the vault is locked too."),
      lostChoice,
    ],
    [
      {
        label: "Replace it",
        run: async (display) => {
          const chosen = lostChoice.querySelector<HTMLInputElement>("input:checked");
          const lost = vault!.devices[Number(chosen?.value ?? 0)]!;
          const left = usableDevices(vault!).filter((device) => device !== lost);
          if (left.length < 2) return [say("Two other devices have to sign for that. This vault has no backup.")];
          if (fresh?.lost !== lost) {
            const live = await load();
            // A passkey window opens in this click. A key of an account needs none.
            fresh = { lost, device: lost.kind === "passkey" ? await createPasskey(left) : live.makeTrialKey() };
          }
          const { device } = fresh;
          const approvals = startApprovals(false, nextClick(display));
          try {
            await (await load()).replaceDevice(vault!, lost, device, approvals.approve);
          } finally {
            approvals.close();
            await refresh().catch(() => {});
          }
          fresh = null;
          showLost();
          return [say("The lost device can no longer sign. The new one is in its place.")];
        },
      },
    ],
  );

  const forget = make("button", { type: "button", className: "text-button" }, say("Forget this vault"));
  forget.addEventListener("click", () => {
    forgetVault();
    location.reload();
  });
  get("#vault-more > div").append(
    make(
      "section",
      {},
      make("p", { className: "fine" }, say("This browser remembers the vault's addresses and no key. The passkeys stay in your password manager until you delete them there.")),
      forget,
    ),
  );
}

// ---- A vault of an earlier visit ----

function offerStored(stored: Vault): void {
  const result = newResult();
  const place = get("#vault-back");
  const resume = actionButton(
    {
      label: "Continue",
      run: async () => {
        const live = await load();
        await live.resumeVault(stored);
        vault = stored;
        const { locked } = await refresh();
        showVault();
        for (const button of [...steps[FIRST]!.buttons, ...steps[SECOND]!.buttons]) button.disabled = true;
        goTo(locked ? UNLOCK : HACK);
        steps[locked ? UNLOCK : HACK]!.title.focus({ preventScroll: true });
        place.hidden = true;
        return [];
      },
    },
    result,
  );
  const forget = make("button", { type: "button", className: "plain-button" }, say("Forget it"));
  forget.addEventListener("click", () => {
    forgetVault();
    place.hidden = true;
    steps[FIRST]!.title.focus({ preventScroll: true });
  });
  place.append(
    make("h4", {}, say("Your vault is still there")),
    make("p", {}, addressLink(stored.address)),
    make("div", { className: "buttons" }, resume, forget),
    result,
  );
  place.hidden = false;
}

export function startVault(): void {
  startSteps();
  startMore();
  goTo(FIRST);
  const stored = storedVault();
  if (stored) offerStored(stored);
}
