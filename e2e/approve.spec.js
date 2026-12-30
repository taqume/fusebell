import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { authDigest, cancelPayment, queuePayment, renewVault, transfer } from "@fusebell/core";
import { Address, Networks, StrKey, hash, xdr } from "@stellar/stellar-sdk/base";
import { APPROVE, DEMO, addPasskeyDevice, expect, test } from "./sites.js";

const { policy, token } = JSON.parse(
  readFileSync(new URL("../deployment.json", import.meta.url), "utf8"),
);
const VAULT = StrKey.encodeContract(randomBytes(32));
const RECIPIENT = StrKey.encodeEd25519PublicKey(randomBytes(32));

/** What a vault asks its signers to approve. */
function preimageOf(operation) {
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
      signatureExpirationLedger: 123,
      address: Address.fromString(VAULT).toScAddress(),
      invocation,
    }),
  );
  return preimage.toXdr();
}

/** Opens the approval page from `origin`, sends it a request and collects its answers. */
async function open(context, request, origin = DEMO, address = APPROVE) {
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

test("shows the payment it decoded", async ({ context }) => {
  const { page } = await open(context, { type: "sign", preimage: payment(), credentialId: [1] });
  await expect(page.getByRole("heading")).toHaveText("Pay 3,000 test XLM");
  for (const fact of [RECIPIENT, VAULT, "Stellar testnet", "ledger 123", DEMO]) {
    await expect(page.getByText(fact, { exact: true })).toBeVisible();
  }
});

test("a passkey signs the vault's digest", async ({ context }) => {
  // One page keeps its passkeys, so it is created and used in the same window.
  const { page, ask, answers } = await open(context, { type: "create" });
  await page.evaluate(() => (window.close = () => {}));
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect.poll(async () => (await answers()).at(-1)?.type).toBe("created");
  const { publicKey, credentialId } = (await answers()).at(-1);
  await page.reload();

  const preimage = payment();
  await ask({ type: "sign", preimage, credentialId });
  await page.getByRole("button", { name: "Approve with passkey" }).click();
  await expect.poll(async () => (await answers()).at(-1)?.type).toBe("signed");
  const { authenticatorData, clientDataJSON, signature } = (await answers()).at(-1);

  const client = JSON.parse(Buffer.from(clientDataJSON));
  expect(client.origin).toBe(APPROVE);
  expect(client.challenge).toBe(
    Buffer.from(authDigest(VAULT, hash(preimage))).toString("base64url"),
  );
  const signed = Buffer.concat([
    Buffer.from(authenticatorData),
    createHash("sha256").update(Buffer.from(clientDataJSON)).digest(),
  ]);
  const key = createPublicKey({ key: Buffer.from(publicKey), format: "der", type: "spki" });
  expect(verify("sha256", signed, key, Buffer.from(signature))).toBe(true);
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

for (const [language, pay, refused, rejected] of [
  ["tr", "3.000,5 test XLM öde", "Reddedildi", "isteği sen geri çevirdin"],
  ["es", "Pagar 3.000,5 XLM de prueba", "Rechazado", "rechazaste la solicitud"],
]) {
  test(`speaks the language of the site that opened it, ${language}`, async ({ context }) => {
    const address = `${APPROVE}/?lang=${language}`;
    const ask = (preimage) =>
      open(context, { type: "sign", preimage, credentialId: [1] }, DEMO, address);
    const { page, answers } = await ask(payment(30_005_000_000n));
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.getByRole("heading")).toHaveText(pay);
    await expect(page.getByText(RECIPIENT, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.evaluate(() => (window.close = () => {}));
    await page.getByRole("button").last().click();
    await expect.poll(async () => (await answers()).at(-1).reason).toBe(rejected);

    const { page: other } = await ask(payment(-1n));
    await expect(other.getByRole("heading")).toHaveText(refused);
    await expect(other.getByRole("button")).toHaveCount(1);
  });
}

test("an unknown language is English", async ({ page }) => {
  await page.goto(`${APPROVE}/?lang=constructor`);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading")).toHaveText("Nothing to approve");
});

test("shows an announcement as what it is", async ({ context }) => {
  const order = { to: RECIPIENT, amount: 25_000_000n };
  const { page } = await open(context, {
    type: "sign",
    preimage: preimageOf(queuePayment(VAULT, policy, order)),
    credentialId: [1],
  });
  await expect(page.getByRole("heading")).toHaveText("Announce a payment of 2.5");
});

test("a cancellation cannot be mistaken for a payment", async ({ context }) => {
  const order = { to: RECIPIENT, amount: 5_000_000_000n };
  const { page } = await open(context, {
    type: "sign",
    preimage: preimageOf(cancelPayment(VAULT, policy, order)),
    credentialId: [1],
  });
  await expect(page.getByRole("heading")).toHaveText("Cancel the waiting payment of 500");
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
  const { page, answers } = await open(context, null, "https://fusebell.vercel.app.example.com");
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
