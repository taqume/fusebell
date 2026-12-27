import { addPasskeyDevice, expect, serveBuild, test } from "./sites.js";

const WALLET = "https://wallet.example";

test("a Smart Account Kit wallet subscribes, and one passkey cannot pay a large sum", async ({
  context,
  page,
}) => {
  test.setTimeout(150_000);
  await serveBuild(context, WALLET, "examples/smart-account-kit");
  await page.goto(WALLET);
  await addPasskeyDevice(page);
  const questions = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    return dialog.accept();
  });
  await page.getByRole("button", { name: "Run" }).click();
  const steps = page.getByRole("listitem");
  await expect(steps.last()).toHaveText(/^(Done|Stopped)/, { timeout: 140_000 });
  await expect(steps).toHaveText([
    "Create the wallet",
    "Fund the wallet",
    "The wallet",
    "Add an old rule",
    "Add a second passkey",
    "Close the old rule",
    "Subscribe to Fusebell",
    "Pay 10 XLM with one passkey",
    "Pay 500 XLM with one passkey: refused, NotQueued",
    "Pay 500 XLM with both passkeys",
    "Done",
  ]);
  expect(questions).toEqual([expect.stringContaining('rule 1 "Old phone"')]);
});
