import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  addPolicy,
  addSigner,
  authDigest,
  cancelPayment,
  queuePayment,
  removeRecipient,
  removeSigner,
  renewVault,
  saveRecipient,
  scvStruct,
  setLimit,
  setPackages,
  signerScVal,
  transfer,
} from "@fusebell/core";
import { Address, Networks, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk/base";
import { APPROVE, DEMO, addPasskeyDevice, expect, test } from "./sites.js";

const { policy, token, registry, passkeyVerifier } = JSON.parse(
  readFileSync(new URL("../deployment.json", import.meta.url), "utf8"),
);
const VAULT = StrKey.encodeContract(randomBytes(32));
const RECIPIENT = StrKey.encodeEd25519PublicKey(randomBytes(32));

/** The ledger the page sees, and one in which a usual request ends: 60 ledgers, five minutes. */
const LATEST = 1_000;
const EXPIRATION = LATEST + 60;
const PASSKEY = { kind: "external", verifier: passkeyVerifier, key: new Uint8Array(randomBytes(97)) };
const ACCOUNT_DEVICE = { kind: "delegated", address: StrKey.encodeEd25519PublicKey(randomBytes(32)) };

const RPC = "https://soroban-testnet.stellar.org";
const u32 = (value) => nativeToScVal(value, { type: "u32" });

/** Rule 0 of the vault lists two devices, with the numbers 4 and 7. */
const ledger = Object.fromEntries(
  [
    [
      ["ContextRuleData", 0],
      scvStruct({
        context_type: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Default")]),
        name: nativeToScVal("main", { type: "string" }),
        policy_ids: xdr.ScVal.scvVec([u32(0)]),
        signer_ids: xdr.ScVal.scvVec([u32(4), u32(7)]),
        valid_until: xdr.ScVal.scvVoid(),
      }),
    ],
    [["SignerData", 4], scvStruct({ signer: signerScVal(ACCOUNT_DEVICE), count: u32(1) })],
    [["SignerData", 7], scvStruct({ signer: signerScVal(PASSKEY), count: u32(1) })],
  ].map(([[name, number], val]) => {
    const place = {
      contract: Address.fromString(VAULT).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), u32(number)]),
      durability: xdr.ContractDataDurability.persistent,
    };
    const entry = new xdr.ContractDataEntry({ ext: xdr.ExtensionPoint.v0(), ...place, val });
    return [
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(place)).toXdr("base64"),
      xdr.LedgerEntryData.contractData(entry).toXdr("base64"),
    ];
  }),
);

function answerFromLedger(route) {
  const { id, params } = route.request().postDataJSON();
  const entries = params.keys.filter((key) => ledger[key]).map((key) => ({ key, xdr: ledger[key] }));
  const headers = { "access-control-allow-origin": "*" };
  return route.fulfill({ headers, json: { jsonrpc: "2.0", id, result: { latestLedger: LATEST, entries } } });
}

/** What a vault asks its signers to approve. */
function preimageOf(operation, expiration = EXPIRATION) {
  const { hostFunction } = operation.body.invokeHostFunctionOp;
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      hostFunction.invokeContract,
    ),
    subInvocations: [],
  });
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
    new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
      networkId: hash(Networks.TESTNET),
      nonce: 7n,
      signatureExpirationLedger: expiration,
      address: Address.fromString(VAULT).toScAddress(),
      invocation,
    }),
  );
  return preimage.toXdr();
}

/** Opens the approval page from `origin`, sends it a request and collects its answers. */
async function open(context, request, { origin = DEMO, address = APPROVE, rpc = answerFromLedger } = {}) {
  await context.route(`${RPC}/**`, rpc);
  await context.route(`${origin}/opener`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Opener</title>" }),
  );
  const opener = await context.newPage();
  await opener.goto(`${origin}/opener`);
  const [page] = await Promise.all([
    context.waitForEvent("page"),
    opener.evaluate((url) => {
      window.answers = [];
      window.addEventListener("message", ({ origin, data }) => {
        window.answers.push({ origin, ...data });
      });
      window.child = window.open(url);
    }, address),
  ]);
  await page.waitForLoadState();
  await addPasskeyDevice(page);
  const ask = (message) =>
    opener.evaluate(
      ([target, { preimage, credentialId, ...rest }]) =>
        window.child.postMessage(
          {
            ...rest,
            ...(preimage && { preimage: Uint8Array.from(preimage) }),
            ...(credentialId && { credentialId: Uint8Array.from(credentialId) }),
          },
          target,
        ),
      [
        APPROVE,
        {
          ...message,
          ...(message.preimage && { preimage: [...message.preimage] }),
          ...(message.credentialId && { credentialId: [...message.credentialId] }),
        },
      ],
    );
  const answers = () =>
    opener.evaluate(() =>
      window.answers.map((answer) =>
        Object.fromEntries(
          Object.entries(answer).map(([k, v]) => [k, v instanceof Uint8Array ? [...v] : v]),
        ),
      ),
    );
  if (request) await ask(request);
  return { page, opener, ask, answers };
}

const payment = (amount = 3_000n * 10_000_000n) =>
  preimageOf(transfer(token, { from: VAULT, to: RECIPIENT, amount }));

const signing = (preimage, more) => ({ type: "sign", preimage, credentialId: [1], ...more });
const stay = (page) => page.evaluate(() => (window.close = () => {}));

test("shows the payment it decoded, with the time that is left", async ({ context }) => {
  const { page } = await open(context, signing(payment()));
  await expect(page.getByRole("heading")).toHaveText("Pay 3\u202f000.00 test XLM");
  for (const fact of [RECIPIENT, VAULT, "Stellar testnet", "about 5 minutes", DEMO]) {
    await expect(page.getByText(fact, { exact: true })).toBeVisible();
  }
});

/** Makes a passkey on the page. The test's authenticator counts as one inside this computer. */
async function createPasskey({ page, answers }) {
  await stay(page);
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("heading")).toHaveText("Your passkey is on this device");
  expect((await answers()).some(({ type }) => type === "created")).toBe(false);
  await page.getByRole("button", { name: "Keep this one" }).click();
  await expect.poll(async () => (await answers()).at(-1)?.type).toBe("created");
  return (await answers()).at(-1);
}

async function approve({ page, answers }, label = "Approve with passkey") {
  await stay(page);
  const before = (await answers()).filter(({ type }) => type === "signed").length;
  await page.getByRole("button", { name: label }).click();
  const signed = async () => (await answers()).filter(({ type }) => type === "signed");
  await expect.poll(async () => (await signed()).length).toBe(before + 1);
  return (await signed()).at(-1);
}

function expectSignature({ authenticatorData, clientDataJSON, signature }, publicKey, digest) {
  const client = JSON.parse(Buffer.from(clientDataJSON));
  expect(client.origin).toBe(APPROVE);
  expect(client.challenge).toBe(Buffer.from(digest).toString("base64url"));
  const signed = Buffer.concat([
    Buffer.from(authenticatorData),
    createHash("sha256").update(Buffer.from(clientDataJSON)).digest(),
  ]);
  const key = createPublicKey({ key: Buffer.from(publicKey), format: "der", type: "spki" });
  expect(verify("sha256", signed, key, Buffer.from(signature))).toBe(true);
}

test("a passkey signs the vault's digest, and the same payment again only with a warning", async ({ context }) => {
  // One page keeps its passkeys, so it is created and used in the same window.
  const opened = await open(context, { type: "create" });
  const { page, ask } = opened;
  const { publicKey, credentialId, name } = await createPasskey(opened);
  // The name tells it from others in a list of passkeys.
  expect(name).toMatch(/^Fusebell vault, .*20\d\d.*\d:\d\d/);

  const again = page.getByText("You approved the same payment less than a minute ago.");
  for (const isRepeated of [false, true]) {
    await page.reload();
    const preimage = payment();
    await ask({ type: "sign", preimage, credentialId });
    await expect(page.getByRole("button", { name: "Approve with passkey" })).toBeVisible();
    await expect(again).toHaveCount(isRepeated ? 1 : 0);
    expectSignature(await approve(opened), publicKey, authDigest(VAULT, hash(preimage)));
  }
  await page.reload();
  await ask({ type: "sign", preimage: payment(5n), credentialId });
  await expect(page.getByRole("heading")).toHaveText("Pay 0.0000005 test XLM");
  await expect(again).toHaveCount(0);

  // A new device proves itself with a text that no vault takes for an order.
  await page.reload();
  const text = new TextEncoder().encode(`Fusebell device test ${"0a".repeat(32)}`);
  await ask({ type: "sign", preimage: text, credentialId });
  await expect(page.getByRole("heading")).toHaveText("Test the new device");
  expectSignature(await approve(opened, "Sign the test"), publicKey, hash(text));
});

test("a second passkey does not go to a device that has one", async ({ context }) => {
  const opened = await open(context, { type: "create" });
  const { page, ask } = opened;
  const { credentialId } = await createPasskey(opened);
  await page.reload();
  // Pages can only hand over arrays of bytes, so the opener builds them.
  await opened.opener.evaluate(
    ([target, id]) => window.child.postMessage({ type: "create", exclude: [Uint8Array.from(id)] }, target),
    [APPROVE, credentialId],
  );
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This device already holds a passkey of the vault. Use another one.",
  );
  await page.reload();
  await ask({ type: "create" });
  await expect(page.getByRole("button", { name: "Create passkey" })).toBeEnabled();
});

test("signs nothing that stays valid for more than an hour, or no longer", async ({ context }) => {
  const order = renewVault(VAULT, policy, 1);
  for (const [expiration, reason] of [
    [LATEST + 721, "The request stays valid for more than an hour. Nothing was signed."],
    [LATEST, "The time for this request is over. Nothing was signed."],
  ]) {
    const { page, answers } = await open(context, signing(preimageOf(order, expiration)));
    await expect(page.getByRole("heading")).toHaveText("Refused");
    await expect(page.getByText(reason)).toBeVisible();
    await expect(page.getByRole("button")).toHaveText(["Close"]);
    expect((await answers()).at(-1).type).toBe("refused");
  }
  const { page } = await open(context, signing(preimageOf(order, LATEST + 720)));
  await expect(page.getByText("about 60 minutes")).toBeVisible();
});

test("the button goes when the time is over", async ({ context }) => {
  await context.clock.install();
  const { page } = await open(context, signing(preimageOf(renewVault(VAULT, policy, 1), LATEST + 24)));
  const button = page.getByRole("button", { name: "Approve with passkey" });
  await expect(button).toBeEnabled();
  await expect(page.getByText("about 2 minutes")).toBeVisible();
  await context.clock.runFor(121_000);
  await expect(page.getByText("The time for this request is over")).toBeVisible();
  await expect(button).toBeDisabled();
});

test("without the ledger it signs nothing, says why and can try again", async ({ context, problems }) => {
  let isDown = true;
  const rpc = (route) => (isDown ? route.abort() : answerFromLedger(route));
  const { page } = await open(context, signing(payment()), { rpc });
  await expect(page.getByRole("heading")).toHaveText("The request cannot be checked");
  await expect(page.getByText("Stellar testnet does not answer. Nothing was signed.")).toBeVisible();
  await expect(page.getByRole("button")).toHaveText(["Try again", "Reject"]);
  isDown = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading")).toHaveText("Pay 3\u202f000.00 test XLM");
  expect(problems.splice(0).every((text) => text.includes("ERR_FAILED"))).toBe(true);
});

test("shows every change of the account in full", async ({ context }) => {
  const elsewhere = StrKey.encodeContract(randomBytes(32));
  const team = ACCOUNT_DEVICE.address;
  const packages = [{ name: "@scope/one", owner: team }];
  const settings = { registry, packages, token, recipients: [RECIPIENT], dailyLimit: 1_000_000_000n, queueDelay: 86_400 };
  const keyOf = (device) => Buffer.from(device.key.slice(1, 33)).toString("hex");
  const added = { ...PASSKEY, key: new Uint8Array(randomBytes(97)) };
  const stranger = { ...added, verifier: elsewhere };
  const cases = [
    [removeRecipient(VAULT, policy, RECIPIENT), "Forget a saved recipient", RECIPIENT],
    [setLimit(VAULT, policy, 0n), "Set the daily limit to 0.00"],
    [setPackages(VAULT, policy, { registry, packages }), "Change what the vault follows", `@scope/one, team ${team}`, "Fusebell's registry"],
    [setPackages(VAULT, policy, { registry: elsewhere, packages }), "Change what the vault follows", elsewhere, "This page does not know this registry."],
    [addPolicy(VAULT, policy, settings), "Protect this account with Fusebell", "100.00 test XLM", "24 hours", RECIPIENT, `@scope/one, team ${team}`],
    [addSigner(VAULT, added), "Add a device to the vault", keyOf(added), "3"],
    [addSigner(VAULT, stranger), "Add a device to the vault", elsewhere, "This page does not know the contract"],
    // By number in the request, by its key on the page.
    [removeSigner(VAULT, 4), "Remove a device from the vault", team, "1"],
    [removeSigner(VAULT, 7), "Remove a device from the vault", keyOf(PASSKEY)],
  ];
  for (const [operation, title, ...facts] of cases) {
    const { page } = await open(context, signing(preimageOf(operation)));
    await expect(page.getByRole("heading")).toHaveText(title);
    for (const fact of facts) await expect(page.getByText(fact).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve with passkey" })).toBeVisible();
    await page.close();
  }
  const own = signing(preimageOf(removeSigner(VAULT, 7)), { credentialId: [...PASSKEY.key.slice(65)] });
  const { page } = await open(context, own);
  await expect(page.getByText("This is the passkey you approve with.")).toBeVisible();
  const { page: other } = await open(context, signing(preimageOf(removeSigner(VAULT, 5))));
  await expect(other.getByText("The account does not know this device. Nothing was signed.")).toBeVisible();
});

test("asks to compare the address wherever money may go there", async ({ context }) => {
  const order = { to: RECIPIENT, amount: 5n };
  for (const operation of [
    transfer(token, { from: VAULT, ...order }),
    queuePayment(VAULT, policy, order),
    saveRecipient(VAULT, policy, RECIPIENT),
  ]) {
    const { page } = await open(context, signing(preimageOf(operation)));
    await expect(page.getByText("Compare the whole address")).toBeVisible();
  }
});

test("the buttons stay in sight in every window", async ({ context }) => {
  for (const [width, height] of [[480, 820], [390, 640], [320, 480]]) {
    const { page } = await open(context, signing(payment()));
    await page.setViewportSize({ width, height });
    for (const name of ["Approve with passkey", "Reject"]) {
      await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("refuses what it cannot show, without a button to sign it", async ({ context }) => {
  const elsewhere = StrKey.encodeContract(randomBytes(32));
  const cases = [
    preimageOf(transfer(elsewhere, { from: VAULT, to: RECIPIENT, amount: 1n })),
    preimageOf(transfer(token, { from: RECIPIENT, to: RECIPIENT, amount: 1n })),
    preimageOf(queuePayment(VAULT, elsewhere, { to: RECIPIENT, amount: 1n })),
    payment(-1n),
    payment().slice(0, -4),
  ];
  for (const preimage of cases) {
    const { page, answers } = await open(context, {
      type: "sign",
      preimage,
      credentialId: [1],
    });
    await expect(page.getByRole("heading")).toHaveText("Refused");
    await expect(page.getByRole("button")).toHaveText(["Close"]);
    expect((await answers()).at(-1).type).toBe("refused");
  }
});

for (const [locale, pay, refused, rejected] of [
  ["tr-TR", "3\u202f000.50 test XLM öde", "Reddedildi", "isteği sen geri çevirdin"],
  ["es-MX", "Pagar 3\u202f000.50 XLM de prueba", "Rechazado", "rechazaste la solicitud"],
]) {
  test.describe(locale, () => {
    test.use({ locale });
    test(`speaks the language of the browser, ${locale}`, async ({ context }) => {
      const ask = (preimage) => open(context, signing(preimage));
      const { page, answers } = await ask(payment(30_005_000_000n));
      await page.setViewportSize({ width: 320, height: 640 });
      await expect(page.locator("html")).toHaveAttribute("lang", locale.slice(0, 2));
      await expect(page.getByRole("heading")).toHaveText(pay);
      await expect(page.getByText(RECIPIENT, { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      await stay(page);
      await page.getByRole("button").last().click();
      await expect.poll(async () => (await answers()).at(-1).reason).toBe(rejected);

      const { page: other } = await ask(payment(-1n));
      await expect(other.getByRole("heading")).toHaveText(refused);
      await expect(other.getByRole("button")).toHaveCount(1);
    });
  });
}

test("the site that asks does not choose the language, the visitor does", async ({ context }) => {
  const { page } = await open(context, signing(payment()), { address: `${APPROVE}/?lang=es` });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading")).toHaveText("Pay 3\u202f000.00 test XLM");
  await page.getByRole("combobox", { name: "Language" }).selectOption("Türkçe");
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  const { page: next } = await open(context, null);
  await expect(next.getByRole("heading")).toHaveText("İstek bekleniyor");
});

test("shows an announcement as what it is", async ({ context }) => {
  const order = { to: RECIPIENT, amount: 25_000_000n };
  const { page } = await open(context, {
    type: "sign",
    preimage: preimageOf(queuePayment(VAULT, policy, order)),
    credentialId: [1],
  });
  await expect(page.getByRole("heading")).toHaveText("Announce a payment of 2.50");
});

test("a cancellation cannot be mistaken for a payment", async ({ context }) => {
  const order = { to: RECIPIENT, amount: 5_000_000_000n };
  const { page } = await open(context, {
    type: "sign",
    preimage: preimageOf(cancelPayment(VAULT, policy, order)),
    credentialId: [1],
  });
  await expect(page.getByRole("heading")).toHaveText("Cancel the waiting payment of 500.00");
  await expect(page.getByText(RECIPIENT, { exact: true })).toBeVisible();
  await expect(page.getByText("Nothing is paid.")).toBeVisible();
});

test("an unlock says that it cancels every waiting payment", async ({ context }) => {
  const { page } = await open(context, {
    type: "sign",
    preimage: preimageOf(renewVault(VAULT, policy, 3)),
    credentialId: [1],
  });
  await expect(page.getByRole("heading")).toHaveText("Unlock the vault and cancel what waits");
  await expect(page.getByText("3", { exact: true })).toBeVisible();
  await expect(page.getByText("Every payment that waits in the vault's queue is cancelled.")).toBeVisible();
});

test("ignores requests from any other site", async ({ context, problems }) => {
  const { page, answers } = await open(context, null, { origin: "https://fusebell.vercel.app.example.com" });
  await page.waitForTimeout(500);
  await expect(page.getByRole("heading")).toHaveText("Waiting for the request");
  expect(await answers()).toEqual([]);
  // The browser reports the "ready" message it did not deliver to the stranger.
  expect(problems.splice(0).every((text) => text.includes("postMessage"))).toBe(true);
});

test("explains itself when opened directly", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(APPROVE);
  await expect(page.getByRole("heading")).toHaveText("Nothing to approve");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});
