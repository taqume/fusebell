import { readFileSync } from "node:fs";
import { TESTNET, createServer, fromBase64, readRecord, toBase64 } from "@fusebell/core";
import { Keypair, Networks, hash } from "@stellar/stellar-sdk/base";
import { APPROVE, DEMO, addPasskeyDevice, expect, test } from "./sites.js";

/** Live transactions take a few ledgers each. */
const LIVE = 150_000;
/** The first request of a new browser may take ten seconds. */
const ANSWER = { timeout: 25_000 };

const fixture = (file) =>
  JSON.parse(
    readFileSync(new URL(`../packages/core/test/fixtures/${file}`, import.meta.url), "utf8"),
  );
const release = fixture("stellar-sdk-17.5.0.json");
const attestations = fixture("stellar-sdk-17.5.0.attestations.json");
const evidence = JSON.parse(
  readFileSync(new URL("../docs/evidence.json", import.meta.url), "utf8"),
);
const balance = (page, account) => page.locator(`[data-balance="${account}"]`);

async function expectNoSidewaysScroll(page) {
  const [content, window] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    innerWidth,
  ]);
  expect(content).toBeLessThanOrEqual(window);
}

for (const [width, height] of [
  [1280, 900],
  [320, 640],
]) {
  test(`the recorded run plays by itself at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(DEMO);
    await page.locator(".board").scrollIntoViewIfNeeded();
    await expect(page.locator("#run-label")).toContainText("Recorded testnet run");
    await expect(page.locator(".board")).toHaveAttribute("data-steps", /settled/, ANSWER);
    await expect(balance(page, "plain")).toHaveText("2,000");
    await expect(page.locator("#plain-theft")).toHaveText("Stolen");
    await expect(balance(page, "vault")).toHaveText("4,800");
    await expect(page.locator("#guarded-theft")).toHaveText("Refused");
    await expect(balance(page, "landlord")).toHaveText("200");
    await expect(balance(page, "bot")).toHaveText("50");
    const links = page.locator("#steps a");
    await expect(links).toHaveCount(6);
    const targets = await links.evaluateAll((all) => all.map(({ href }) => href));
    expect(new Set(targets).size).toBe(6);
    for (const href of targets) {
      expect(href).toMatch(/^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/);
    }
    await expectNoSidewaysScroll(page);
  });
}

test("the story and the accounts fit on a small laptop's screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(DEMO);
  expect(await page.locator(".hero").evaluate((hero) => hero.offsetHeight)).toBeLessThanOrEqual(720);
  await page.locator(".board").scrollIntoViewIfNeeded();
  await expect(page.locator("#run-note")).toContainText("The thief took", ANSWER);
  // The bar floats above the scene, which leaves room for it.
  expect(await page.locator(".board").evaluate((board) => board.offsetHeight)).toBeLessThanOrEqual(720);
});

test("a visitor can go to any step of the recording", async ({ page }) => {
  await page.goto(DEMO);
  await page.getByRole("button", { name: "With Fusebell, the transfer is refused" }).click();
  await expect(balance(page, "plain")).toHaveText("2,000");
  await expect(balance(page, "vault")).toHaveText("5,000");
  await expect(page.locator("#steps [aria-current]")).toContainText("Same key, same amount");
  await expect(balance(page, "thief")).toHaveText("3,000");
  await page.getByRole("button", { name: "The thief has the user's key" }).click();
  await expect(balance(page, "plain")).toHaveText("5,000");
  await expect(page.locator("#steps a")).toHaveCount(1);
});

test("the first screen starts the theft with one press", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(DEMO);
  await page.getByRole("link", { name: "Play the thief" }).click();
  await expect(page.locator(".board")).toHaveAttribute("data-steps", " ready");
  await expect(page.locator("#steal")).toHaveText("Let a bot prove the hijack");
  await expect(page.locator("#steps")).toBeInViewport();
  // The next press needs no scrolling, on a small laptop too.
  await expect(page.locator("#steal")).toBeInViewport({ ratio: 1 });
  // The visitor has begun, so the recording does not play over it.
  await expect(page.locator(".board")).not.toHaveAttribute("data-playing");
});

test("every part of the page can be read before anybody scrolls", async ({ page }) => {
  await page.goto(DEMO);
  await page.waitForSelector("#status-body dl");
  const hidden = await page.evaluate(async () => {
    // The first step enters when the page opens, whether anybody scrolls or not.
    const entering = document.getAnimations().filter((a) => ["land", "open"].includes(a.animationName));
    await Promise.all(entering.map(({ finished }) => finished));
    const nodes = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
    const found = [];
    while (nodes.nextNode()) {
      const { nodeValue, parentElement } = nodes.currentNode;
      if (!nodeValue.trim() || parentElement.closest(".unseen, .coin")) continue;
      const shown = parentElement.checkVisibility({ visibilityProperty: true });
      if (shown && !parentElement.checkVisibility({ opacityProperty: true })) found.push(nodeValue);
    }
    return found;
  });
  expect(hidden).toEqual([]);
  await expect(page.locator("#steps [aria-current] strong")).toHaveText("The thief has the key");
  await expect(page.locator("#clock")).not.toHaveText("00.0");
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("a visitor plays the thief, in the order of the recording", async ({ page }) => {
  await page.goto(DEMO);
  await page.locator(".board").scrollIntoViewIfNeeded();
  await page.waitForSelector(".board[data-playing]");
  const board = page.locator(".board");
  const steps = [
    ["Play the thief", "ready"],
    ["Let a bot prove the hijack", "claimed"],
    ["Steal without Fusebell", "stolen"],
    ["Steal with Fusebell", "refused"],
    ["Pay the rent", "rent"],
  ];
  await page.locator("#steal").focus();
  let shown = "";
  for (const [label, step] of steps) {
    await expect(page.locator("#steal")).toHaveText(label);
    await page.keyboard.press("Enter");
    shown += ` ${step}`;
    await expect(board).toHaveAttribute("data-steps", shown);
    await expect(board).not.toHaveAttribute("data-playing");
  }
  await expect(page.locator("#run-label")).toContainText("Recorded testnet run");
  await expect(balance(page, "plain")).toHaveText("2,000");
  await expect(balance(page, "vault")).toHaveText("4,800");
  await expect(board).toHaveAttribute("data-steps", `${shown} settled`);
  await expect(page.locator("#steps a")).toHaveCount(6);
  await expect(page.locator("#steal")).toHaveText("Play the thief");
});

test("each step changes the scene, and refused money comes back", async ({ page }) => {
  await page.goto(DEMO);
  const scene = page.locator("#replay");
  await page.getByRole("button", { name: "With Fusebell, the transfer is refused" }).click();
  await expect(page.locator(".coin")).toHaveText("3,000");
  await expect(scene).toHaveAttribute("data-scene", "refused");
  await expect(page.getByText("Refused", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".coin")).toHaveCount(0);
  await expect(balance(page, "vault")).toHaveText("5,000");
  await expect(balance(page, "thief")).toHaveText("3,000");
  const green = await scene.evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.getByRole("button", { name: "Without Fusebell, the money is gone" }).click();
  await expect(scene).toHaveAttribute("data-scene", "stolen");
  await expect(scene).not.toHaveCSS("background-color", green);

  // The longest text of a coin stays on one line inside it, in every language.
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 800 });
    for (const language of ["en", "tr", "es"]) {
      await page.goto(`${DEMO}/?lang=${language}`);
      // The coin exists for half a second only, so it is measured in the moment of the click.
      const { lines, room } = await page.evaluate(() => {
        document.querySelector('[data-step="claimed"] button').click();
        const coin = document.querySelector(".coin");
        const text = document.createRange();
        text.selectNodeContents(coin);
        const before = getComputedStyle(coin, "::before");
        const scale = coin.getBoundingClientRect().width / coin.offsetWidth;
        return {
          lines: new Set([...text.getClientRects()].map(({ top }) => Math.round(top))).size,
          room: parseFloat(before.width) - text.getBoundingClientRect().width / scale,
        };
      });
      expect(lines, `${language} at ${width}`).toBe(1);
      expect(room, `${language} at ${width}`).toBeGreaterThan(0);
    }
  }
});

test("a visitor changes the language without losing the page", async ({ page }) => {
  await page.goto(DEMO);
  await page.evaluate(() => (window.samePage = true));
  await page.getByRole("button", { name: "With Fusebell, the transfer is refused" }).click();
  await expect(balance(page, "plain")).toHaveText("2,000");
  const before = await page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("button", { name: "Türkçe" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await expect(page.locator("#steps [aria-current] strong")).toHaveText("Reddedildi");
  await expect(balance(page, "plain")).toHaveText("2.000");
  expect(await page.evaluate(() => window.samePage)).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Cüzdan hacklendi. Hırsız reddedildi.");
  await page.goto(`${DEMO}/?lang=es`);
  await expect(page.locator("h1")).toHaveText("Billetera hackeada. Ladrón rechazado.");
});

test.describe("in a Turkish browser", () => {
  test.use({ locale: "tr-TR" });

  test("the site starts in Turkish, and remembers another choice", async ({ page }) => {
    await page.goto(DEMO);
    await expect(page.locator("html")).toHaveAttribute("lang", "tr");
    await expect(page.locator("h1")).toHaveText("Cüzdan hacklendi. Hırsız reddedildi.");
    await page.locator("#language").click();
    await page.getByRole("button", { name: "English" }).click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toHaveText("Hacked wallet. Refused thief.");
  });
});

test.describe("in a German browser", () => {
  test.use({ locale: "de-DE" });

  test("the site starts in English", async ({ page }) => {
    await page.goto(DEMO);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toHaveText("Hacked wallet. Refused thief.");
  });
});

test("the approval page speaks the language of the site", async ({ context, page }) => {
  await installVarial(context, Keypair.random());
  await page.goto(`${DEMO}/?lang=tr#vault`);
  const press = (name) => page.locator(".fold").getByRole("button", { name }).click();
  await press("Varial'ı bağla");
  await expect(page.locator("#vault-steps")).toContainText("Birinci cihaz: G", ANSWER);
  const [creation] = await Promise.all([
    context.waitForEvent("page"),
    press("Geçiş anahtarı oluştur"),
  ]);
  await expect(creation.getByRole("heading")).toHaveText("İkinci cihazı oluştur");
  await creation.getByRole("button", { name: "Reddet" }).click();
  await expect(page.locator("#vault-steps")).toContainText("isteği sen geri çevirdin");
});

test("on a phone, the menu holds the sections and the languages", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(DEMO);
  const status = page.getByRole("link", { name: "Status", exact: true });
  await expect(status).toBeHidden();
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  await expect(page.getByRole("button", { name: "Español" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(status).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await status.click();
  await expect(status).toBeHidden();
  await expect(page.locator("#status-title")).toBeInViewport();
  await expect(page.locator('nav a[href="#status"]')).toHaveAttribute("aria-current", "true");
});

test("a phone shows the essential parts, and the rest on request", async ({ context, page }) => {
  await answerAboutPackage(context);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto(DEMO);
  const inside = async (selector) => {
    const { y, height } = await page.locator(selector).boundingBox();
    return y >= 0 && y + height <= 664;
  };
  for (const part of [".hero-bell .bell", "h1", "#play"]) expect(await inside(part), part).toBe(true);
  for (const part of ["#ring", "#rope", ".hero .command", "#lock", "#scan-answer", "#own"]) {
    await expect(page.locator(part), part).toBeHidden();
  }

  // The headline, both accounts and the next press are on the screen together.
  await page.locator("#play").click();
  await page.getByRole("button", { name: "With Fusebell, the transfer is refused" }).click();
  await expect(page.locator("#replay")).toHaveAttribute("data-scene", "refused");
  await page.locator("#replay").evaluate((scene) => scene.scrollIntoView({ behavior: "instant" }));
  const top = async (selector) => (await page.locator(selector).boundingBox()).y;
  const guarded = await page.locator("#guarded").boundingBox();
  expect(await top("#plain")).toBeLessThan(await top("#thief"));
  expect(await top("#thief")).toBeLessThan(guarded.y);
  expect(guarded.y + guarded.height).toBeLessThanOrEqual(await top("#steal"));
  expect(await inside("#steal")).toBe(true);

  // The changed character is one that the visitor sees.
  await page.locator("#change").click();
  await expect(page.locator("#tiles .changed")).toBeVisible();
  const tile = await page.locator("#tiles span").first().boundingBox();
  expect(tile.width).toBeGreaterThan(36);

  await page.locator("#package-form").scrollIntoViewIfNeeded();
  await expect(page.locator("#package-answer")).toBeEmpty();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.locator(".covered")).toBeVisible(ANSWER);

  await expect(page.locator("#watcher-0")).toBeVisible();
  await expect(page.locator("#record-0")).toBeHidden();
  await page.getByRole("heading", { name: "Watched packages" }).click();
  await expect(page.locator("#record-0")).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("an error that the network explains is shown in its words", async ({ context, page, problems }) => {
  await context.route(/soroban-testnet\.stellar\.org/, (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { jsonrpc: "2.0", id: 1, error: { code: -32603, message: "the ledger is closed for repairs" } },
    }),
  );
  await page.goto(DEMO);
  await page.locator("#tiles").scrollIntoViewIfNeeded();
  await expect(page.locator("#proof-answer")).toContainText("the ledger is closed for repairs", ANSWER);
  problems.length = 0;
});

test("the light along the steps never stops or turns back, and the titles stay", async ({ page }) => {
  await page.goto(DEMO);
  await page.locator(".board").scrollIntoViewIfNeeded();
  await page.waitForSelector(".board[data-playing]");
  const seen = await page.evaluate(async () => {
    const list = document.querySelector("#steps");
    const samples = [];
    while (samples.length < 50) {
      const light = Number(getComputedStyle(list, "::after").scale.split(" ")[0]);
      samples.push({ light, height: list.offsetHeight });
      await new Promise((done) => setTimeout(done, 100));
    }
    return samples;
  });
  for (const [i, { light }] of seen.entries()) {
    if (i > 0) expect(light).toBeGreaterThan(seen[i - 1].light);
  }
  const heights = seen.map(({ height }) => height);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
});

test("the three ways in open one at a time, also from a link and with the keyboard", async ({ page }) => {
  await page.goto(DEMO);
  const [first, wallet, vault] = ["#package", "#wallet", "#vault"].map((id) => page.locator(id));
  await expect(first).toBeVisible();
  await expect(vault).toBeHidden();
  await page.getByRole("tab", { name: "I install packages" }).press("ArrowRight");
  await expect(wallet).toBeVisible();
  await expect(first).toBeHidden();
  await page.getByRole("link", { name: "Your vault" }).click();
  await expect(vault).toBeInViewport();
  await expect(wallet).toBeHidden();
  await expect(page.locator('nav a[href="#vault"]')).toHaveAttribute("aria-current", "true");
  // Only the step whose turn it is lies open.
  await expect(page.locator("#vault-steps .buttons:visible")).toHaveCount(1);
});

for (const language of ["en", "tr", "es"]) {
  test(`every text fits on a small phone in ${language}`, async ({ context, page }) => {
    // The layout is tested here, so the contract's refusal does not have to come from testnet.
    await context.route("https://soroban-testnet.stellar.org/**", (route) => {
      const { id, method } = route.request().postDataJSON();
      if (method !== "simulateTransaction") return route.fallback();
      const result = { error: "HostError: Error(Crypto, InvalidInput)", latestLedger: 2 ** 31, events: [] };
      return route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: { jsonrpc: "2.0", id, result },
      });
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${DEMO}/?lang=${language}`);
    await page.locator("#tiles").scrollIntoViewIfNeeded();
    await page.locator("#change").click();
    await expect(page.locator("#proof-answer")).toHaveAttribute("data-state", "refused", ANSWER);
    for (const tab of ["#tab-package", "#tab-wallet", "#tab-vault"]) {
      await page.locator(tab).click();
      const outside = await page.evaluate(() => {
        const nodes = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        const found = [];
        while (nodes.nextNode()) {
          const element = nodes.currentNode.parentElement;
          if (!nodes.currentNode.nodeValue.trim() || element.closest(".unseen, .address")) continue;
          range.selectNodeContents(nodes.currentNode);
          const { left, right } = range.getBoundingClientRect();
          // A broken seal and the steps of the theft that are not shown take no room.
          if (element.checkVisibility({ visibilityProperty: true }) && (left < 0 || right > innerWidth)) {
            found.push(nodes.currentNode.nodeValue);
          }
        }
        return found;
      });
      expect(outside).toEqual([]);
    }
    await expectNoSidewaysScroll(page);
  });
}

test("no page is wider than a small phone, in any language", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const language of ["en", "tr", "es"]) {
    await page.goto(`${DEMO}/?lang=${language}#package`);
    await page.evaluate(() => document.fonts.ready);
    for (const button of await page.locator(".command:visible").all()) {
      const { x, width } = await button.boundingBox();
      expect(x + width, language).toBeLessThanOrEqual(320 - x);
    }
    await expectNoSidewaysScroll(page);
  }
});

test("a late answer about a package does not move what is below it", async ({ context, page }) => {
  let asked, answer, answered;
  await answerAboutPackage(context);
  await context.route("https://registry.npmjs.org/**", async (route) => {
    asked = true;
    await answered;
    await route.fallback();
  });
  // A phone has no room to keep for it, so nobody asks there before the visitor does.
  for (const width of [900, 1280]) {
    asked = false;
    answered = new Promise((resolve) => (answer = resolve));
    await page.setViewportSize({ width, height: 640 });
    await page.goto(DEMO);
    await page.locator("#package-form").scrollIntoViewIfNeeded();
    await expect.poll(() => asked).toBe(true);
    await page.waitForSelector("#status-body dl");
    const place = () => page.evaluate(() => document.querySelector("#status").offsetTop);
    const before = await place();
    answer();
    await page.waitForSelector(".covered", ANSWER);
    expect(await place(), `${width} px`).toBe(before);
  }
});

test("the scene keeps its shape at every width", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const language of ["en", "tr", "es"]) {
    await page.goto(`${DEMO}/?lang=${language}`);
    await page.locator('[data-step="refused"] button').click();
    for (let width = 320; width <= 1440; width += 40) {
      await page.setViewportSize({ width, height: 800 });
      const faults = await page.evaluate(() => {
        const boxOf = (node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect();
        };
        const bell = document.querySelector("#guarded .bell").getBoundingClientRect();
        const covered = [...document.querySelectorAll("#guarded :is(h3, span, b)")].filter((text) => {
          const { left, right, top, bottom } = boxOf(text);
          return left < bell.right && right > bell.left && top < bell.bottom && bottom > bell.top;
        });
        const broken = [...document.querySelectorAll("#plain-theft, #guarded-theft")].filter(
          (text) => boxOf(text).height > 1.5 * parseFloat(getComputedStyle(text).lineHeight),
        );
        const outside = [...document.querySelectorAll(".account :is(dd, dt)")].filter(
          (text) => boxOf(text).right > text.closest(".account").getBoundingClientRect().right,
        );
        const narrow = [...document.querySelectorAll("#run-note")].filter(
          (text) => text.offsetWidth < 150,
        );
        const marks = [...document.querySelectorAll("#marks li")];
        const crowded = marks.filter((mark, i) => {
          const [box, next] = [mark, marks[i + 1] ?? mark].map((of) => boxOf(of.lastChild));
          return mark !== marks.at(-1) && box.right > next.left && box.bottom > next.top;
        });
        const bar = document.querySelector(".top");
        const beyond = [...bar.querySelectorAll("button, a")].filter(
          (part) =>
            part.checkVisibility({ visibilityProperty: true }) &&
            part.getBoundingClientRect().right > bar.getBoundingClientRect().right,
        );
        return [...covered, ...broken, ...outside, ...narrow, ...crowded, ...beyond].map((text) => text.textContent);
      });
      expect(faults, `${language}, ${width} px`).toEqual([]);
    }
  }
});

test("no English text is left in the other languages", async ({ page }) => {
  const read = async (language) => {
    await page.goto(`${DEMO}/?lang=${language}`);
    await page.waitForSelector("#status-body dl");
    await page.locator("#package-form").scrollIntoViewIfNeeded();
    await page.waitForSelector(".covered", ANSWER);
    return page.evaluate(() => {
      const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const texts = new Set();
      while (nodes.nextNode()) {
        const { nodeValue, parentElement } = nodes.currentNode;
        const written = !parentElement.closest("script, code, .address, .tiles, #languages, textarea");
        if (written && / /.test(nodeValue.trim())) texts.add(nodeValue.replace(/\s+/g, " ").trim());
      }
      return [...texts];
    });
  };
  const english = await read("en");
  expect(english.length).toBeGreaterThan(80);
  // A package with its version is a name.
  const names = /^(@?[\w/-]+ \d+\.\d+\.\d+|\d\d:\d\d:\d\d UTC)$/;
  for (const language of ["tr", "es"]) {
    const texts = await read(language);
    expect(texts.filter((text) => english.includes(text) && !names.test(text))).toEqual([]);
  }
});

test("a part of the page appears when a visitor scrolls to it, and its clock starts then", async ({ page }) => {
  await page.goto(DEMO);
  const moment = page.locator(".moment > .track");
  const ending = await page.locator("#clock").textContent();
  await expect(moment).toHaveClass(/waiting/);
  await moment.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 300);
  // Without a graphics card, the bell above may block the page for seconds.
  await expect(moment).toHaveClass(/arriving/, ANSWER);
  await expect(page.locator("#clock")).toHaveText(/^0/);
  expect(Number(ending)).toBeGreaterThan(20);
  await page.locator("#status-title").scrollIntoViewIfNeeded();
  await expect(page.locator("#status-title")).toHaveClass(/arriving/);
});

test("the page shows every one of its pictures", async ({ page }) => {
  await page.goto(DEMO);
  const pictures = page.locator("main img");
  await expect(pictures).toHaveCount(5);
  // The seal's pictures load when a visitor comes near.
  await page.locator("#proof").scrollIntoViewIfNeeded();
  await expect
    .poll(() => pictures.evaluateAll((all) => all.every(({ naturalWidth }) => naturalWidth > 0)))
    .toBe(true);
});

test("the bell answers a visitor", async ({ page }) => {
  await page.goto(DEMO);
  await page.getByRole("button", { name: "It rings when a hijack is proven" }).click();
  await expect(page.locator("#ring-note")).toContainText("needs npm's signature");
  await expect(page.locator("#hero-bell")).toHaveClass(/ready/, ANSWER);
});

test("the bell is not built while a visitor goes on, only when they stay with it", async ({ page }) => {
  await page.goto(DEMO);
  await page.getByRole("button", { name: "With Fusebell, the transfer is refused" }).click();
  await expect(page.locator("#steps [aria-current]")).toContainText("Same key, same amount");
  await page.waitForTimeout(1_500);
  await expect(page.locator("#hero-bell")).not.toHaveClass(/ready/);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator("#hero-bell")).toHaveClass(/ready/, ANSWER);
});

test("the bell rests on a computer that draws it slowly, until it is rung", async ({ page }) => {
  await page.addInitScript(() => {
    window.drawn = 0;
    const draw = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      window.drawn++;
      return draw.apply(this, args);
    };
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (step) => setTimeout(() => next(step), 80);
  });
  await page.goto(DEMO);
  await expect(page.locator("#hero-bell")).toHaveClass(/ready/, ANSWER);
  const drawnInHalfASecond = () =>
    page.evaluate(async () => {
      const before = window.drawn;
      await new Promise((done) => setTimeout(done, 500));
      return window.drawn - before;
    });
  await expect.poll(drawnInHalfASecond, ANSWER).toBe(0);
  await page.getByRole("button", { name: "It rings when a hijack is proven" }).click();
  expect(await page.evaluate(() => window.drawn)).toBeGreaterThan(0);
  await expect.poll(drawnInHalfASecond).toBeGreaterThan(0);
});

test("reduced motion shows the result at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(DEMO);
  await page.locator(".board").scrollIntoViewIfNeeded();
  await expect(page.locator(".board")).toHaveAttribute("data-steps", /settled/, { timeout: 1_000 });
  // The picture of the bell is enough, its model would block a slow computer for a second.
  await expect(page.locator("#hero-bell")).not.toHaveClass(/ready/);
});

test("a fresh run on testnet ends like the recording, and its visitor may try to steal", async ({ page, problems }) => {
  test.setTimeout(LIVE);
  await page.goto(DEMO);
  await page.getByRole("button", { name: "Run it fresh on testnet" }).press("Enter");
  await expect(page.locator("#run-label")).toContainText("Live on testnet");
  await expect(page.locator("#run-note")).toHaveText(/^Done\./, { timeout: LIVE });
  await expect(balance(page, "plain")).toHaveText("2,000");
  await expect(balance(page, "vault")).toHaveText("4,800");
  await expect(page.locator("#steps a")).toHaveCount(6);

  // The visitor goes on with the key of this very run.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("button", { name: "Now steal it yourself" }).click();
  const [to, sum, answer] = ["#theft-to", "#theft-sum", "#theft-answer"].map((id) => page.locator(id));
  const send = page.getByRole("button", { name: "Send with the stolen key" });
  const thief = await to.inputValue();
  for (const [address, amount, text] of [
    ["GABC", "10", "This is not a Stellar address."],
    [thief, "0", "Enter an amount above 0"],
    [thief, "0.00000001", "Enter an amount above 0"],
    [thief, "4801", "The vault does not hold that much."],
    [Keypair.random().publicKey(), "10", "This account does not exist on testnet."],
    [thief, "0.0000001", "Refused before sending: Incident."],
    [thief, "3000", "Refused before sending: Incident."],
  ]) {
    await to.fill(address);
    await sum.fill(amount);
    await send.click();
    await expect(answer).toContainText(text, ANSWER);
  }
  await expect(answer.locator("a")).toHaveCount(0);
  await page.getByRole("button", { name: "Pay the landlord 200" }).click();
  await expect(answer).toHaveText("Paid. A saved recipient needs only one device. Transaction", { timeout: 60_000 });
  await expectNoSidewaysScroll(page);
  await page.context().route("https://soroban-testnet.stellar.org/**", (route) => route.abort());
  await send.click();
  await expect(answer).toHaveText("Stellar's testnet does not answer right now. Try again in a minute.");
  problems.length = 0;
  await page.keyboard.press("Escape");
  await expect(page.locator("#own-theft")).toBeHidden();
  await page.getByRole("button", { name: "Play the recording again" }).click();
  await expect(page.getByRole("button", { name: "Now steal it yourself" })).toHaveCount(0);
});

test("the contract on testnet judges the signature", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(DEMO);
  const answer = page.locator("#proof-answer");
  await page.locator("#tiles").scrollIntoViewIfNeeded();
  await expect(answer).toHaveAttribute("data-state", "valid", ANSWER);
  await page.getByRole("button", { name: "Change one character" }).click();
  await expect(answer).toHaveAttribute("data-state", "refused", ANSWER);
  await expect(answer).toContainText("Error(Crypto");
  await page.getByRole("button", { name: "Restore npm's signature" }).click();
  await expect(answer).toHaveAttribute("data-state", "valid", ANSWER);
  await page.getByRole("button", { name: "Use another package's signature" }).click();
  await expect(answer).toHaveAttribute("data-state", "refused", ANSWER);
  await expect(answer).toContainText("Error(Crypto");
  await page.getByRole("button", { name: "Restore npm's signature" }).click();
  await expect(answer).toHaveAttribute("data-state", "valid", ANSWER);
  await page.locator("#tiles span").first().click();
  await expect(answer).toHaveAttribute("data-state", "refused", ANSWER);
  await page.getByText("Edit it as text").click();
  await page.locator("#signature").fill("abc");
  await expect(answer).toContainText("This text has 3 characters");
  // The broken seal is the widest thing on a phone.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Use another package's signature" }).click();
  await expect(answer).toHaveAttribute("data-state", "refused", ANSWER);
  await expectNoSidewaysScroll(page);
});

/** npm's answers about the package that the page asks for first. */
async function answerAboutPackage(context, recordStatus = () => 200) {
  const headers = { "access-control-allow-origin": "*" };
  await context.route("https://registry.npmjs.org/**", (route) => {
    if (route.request().url().includes("/attestations/")) {
      return route.fulfill({ status: recordStatus(), headers, json: attestations });
    }
    const json = {
      name: release.name,
      maintainers: [{ name: "alice" }, { name: "<b>bob</b>" }],
      "dist-tags": { latest: release.version },
      versions: { [release.version]: release },
      time: { [release.version]: "2026-12-01T00:00:00.000Z" },
    };
    return route.fulfill({ headers, json });
  });
}

test("a package's publishers and records are shown", async ({ context, page, problems }) => {
  let recordsAnswer = true;
  await answerAboutPackage(context, () => (recordsAnswer ? 200 : 503));
  await page.goto(`${DEMO}/#package`);
  const answer = page.locator("#package-answer");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(answer).toContainText("2 accounts: alice, <b>bob</b>");
  await expect(answer).toContainText("Valid");
  await expect(answer).toContainText("1 of 1 stable releases");
  await expect(page.locator("#measured")).toHaveText(/^\d+ of \d+ npm packages .*Measured on \d+ \w+ 2026$/);
  await expect(answer).toContainText("that needs 10 releases since the first record, and there are 1");
  await expect(answer).toContainText("github.com/stellar/js-stellar-sdk, GitHub's number 33684726");

  recordsAnswer = false;
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(answer).toContainText("npm does not say");
  await expect(answer).toContainText("2 accounts");
  problems.length = 0;
});

/** A lock file and npm's answers for it. A package without an answer here gets npm's 404. */
function lockFile(packages, dependencies = {}) {
  const entries = packages.map(({ name, version = "1.0.0", integrity = `sha512-${name}`, resolved }) => [
    `node_modules/${name}`,
    { version, integrity, resolved: resolved ?? `https://registry.npmjs.org/${name}.tgz` },
  ]);
  return JSON.stringify({ packages: { "": { dependencies }, ...Object.fromEntries(entries) } });
}

async function answerAsNpm(context, answers) {
  await context.route("https://registry.npmjs.org/**", async (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    const { hours = 1_000, status = 200, extra = [] } = answers(name) ?? { status: 404 };
    const at = new Date(Date.now() - hours * 3_600_000).toISOString();
    const versions = ["1.0.0", ...extra];
    const json = {
      name,
      time: Object.fromEntries(versions.map((version) => [version, at])),
      versions: Object.fromEntries(
        versions.map((version) => [version, { name, version, dist: { integrity: `sha512-${name}` } }]),
      ),
    };
    await route.fulfill({ status, headers: { "access-control-allow-origin": "*" }, json });
  });
}

const pasteLockFile = (page, text) =>
  page.locator("#lock").evaluate((field, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", data);
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
  }, text);

test("a lock file is scanned in the browser with the gate's rules", async ({ context, page, problems }) => {
  let busy = true;
  const asked = [];
  await answerAsNpm(context, (name) => {
    asked.push(name);
    if (name === "gone") return null;
    if (name === "busy" && busy) return { status: 503 };
    return { hours: name === "young" ? 5.5 : 1_000 };
  });
  await page.goto(`${DEMO}/#package`);
  await page.locator("#lock-file").setInputFiles({
    name: "package-lock.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      lockFile([
        { name: "fine" },
        { name: "young" },
        { name: "gone" },
        { name: "swapped", integrity: "sha512-other" },
        { name: "<img src=x>", resolved: "https://evil.example/x.tgz" },
        { name: "busy" },
      ]),
    ),
  });
  const state = page.locator("#scan-state");
  const wait = page.locator("#scan-wait li");
  await expect(state).toHaveText("npm did not answer for every package. 4 are checked.");
  await expect(wait).toHaveText([
    "young@1.0.0 is 5 hours old",
    "gone@1.0.0 is not on npm",
    "swapped@1.0.0: npm lists another file",
    "<img src=x>@1.0.0 does not come from npm's registry",
  ]);
  expect(asked.some((name) => name.includes("img"))).toBe(false);

  busy = false;
  await page.getByRole("button", { name: "Check the other 1" }).click();
  await expect(state).toHaveText("5 packages checked");
  await expect(page.locator("#scan-more")).toBeHidden();
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("button", { name: "Türkçe" }).click();
  await expect(state).toHaveText("5 paket incelendi");
  await expect(wait.first()).toHaveText("young@1.0.0 5 saatlik");
  problems.length = 0;
});

test("a scan names past hijacks that the project's ranges accept", async ({ context, page }) => {
  await answerAsNpm(context, () => ({ extra: ["4.4.1", "1.3.2"] }));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`${DEMO}/#package`);
  const packages = [
    { name: "debug", version: "4.4.1" },
    { name: "error-ex", version: "1.3.2" },
    { name: "fine" },
  ];
  await pasteLockFile(page, lockFile(packages, { debug: "^4.3.0", "error-ex": "1.3.2", fine: "*" }));
  const group = page.locator("#scan-past");
  await expect(page.locator("#scan-state")).toHaveText("3 packages checked");
  await expect(group.locator("b")).toHaveText("1");
  await expect(page.locator("#scan-wait b")).toHaveText("0");
  await group.locator("summary").click();
  const line = group.locator("li");
  await expect(line).toHaveText("debug@4.4.2, 8 Sept 2025. You have 4.4.1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  // The narrow page keeps the languages in its menu.
  await page.setViewportSize({ width: 1280, height: 740 });
  for (const [name, text] of [
    ["Türkçe", "debug@4.4.2, 8 Eyl 2025. Sende 4.4.1 var"],
    ["Español", "debug@4.4.2, 8 sept 2025. Tú tienes 4.4.1"],
  ]) {
    await page.locator("#language").click();
    await page.getByRole("button", { name }).click();
    await expect(line).toHaveText(text);
  }

  // A hijacked version that is installed is no longer on npm, so the gate stops on it as well.
  const locked = [{ name: "debug", version: "4.4.2" }];
  await pasteLockFile(page, lockFile(locked, { debug: "^4.3.0" }));
  await expect(line).toHaveText("debug@4.4.2 está en tu archivo de bloqueo");
  await expect(page.locator("#scan-wait b")).toHaveText("1");
  await pasteLockFile(page, "no JSON");
  await expect(group.locator("b")).toHaveText("–");
});

test("a large project is scanned in rounds, and a scan can be stopped", async ({ context, page }) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await context.route("https://registry.npmjs.org/**", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(`${DEMO}/#package`);
  const packages = Array.from({ length: 251 }, (_, i) => ({ name: `p${i}` }));
  await pasteLockFile(page, lockFile(packages));
  const state = page.locator("#scan-state");
  await expect(state).toHaveText("Asking npm: 0 of 250 packages");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("button", { name: "Check the other 251" })).toBeVisible();
  release();
  await context.unroute("https://registry.npmjs.org/**");
  await answerAsNpm(context, () => ({}));
  await page.locator("#scan-more").click();
  await expect(state).toHaveText("250 packages checked");
  await page.getByRole("button", { name: "Check the other 1" }).click();
  await expect(state).toHaveText("251 packages checked");
});

test("a scan says what it could not read", async ({ context, page, problems }) => {
  const guard = `0.0.0-guard.${evidence.team}`;
  await answerAsNpm(context, () => ({ extra: [guard] }));
  await context.route("https://soroban-testnet.stellar.org/**", (route) => route.abort());
  await page.goto(`${DEMO}/#package`);
  const state = page.locator("#scan-state");
  await pasteLockFile(page, lockFile([{ name: "registered" }]));
  await expect(state).toContainText("but Stellar does not answer", ANSWER);
  for (const text of ["no JSON", "[]", '{"lockfileVersion":1}', '{"packages":{"node_modules/a":null}}']) {
    await pasteLockFile(page, text);
    await expect(state).toHaveText("This is no lock file of npm 7, pnpm 8 or Yarn, or of a later version.");
    await expect(page.locator("#scan-wait b")).toHaveText("–");
  }
  await pasteLockFile(page, '{"packages":{"":{}}}');
  await expect(state).toHaveText("This lock file names no packages.");
  await pasteLockFile(page, " ".repeat(10_000_001));
  await expect(state).toHaveText("This file is larger than 10 MB.");
  problems.length = 0;
});

test("a wrong package name is told apart from a silent npm", async ({ context, page, problems }) => {
  let status = 404;
  await context.route("https://registry.npmjs.org/**", (route) =>
    route.fulfill({ status, headers: { "access-control-allow-origin": "*" }, body: "{}" }),
  );
  await page.goto(`${DEMO}/#package`);
  const answer = page.locator("#package-answer");
  await page.getByLabel("Package name").fill("no-such-package");
  await page.keyboard.press("Enter");
  await expect(answer).toHaveText(/no package with this name/);
  status = 503;
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(answer).toHaveText(/does not answer/);
  await page.getByLabel("Package name").fill("not a name");
  await page.keyboard.press("Enter");
  await expect(answer).toHaveText(/Not a valid package/);
  problems.length = 0;
});

test("the status shows what the registry says now", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(DEMO);
  await page.locator("#status").scrollIntoViewIfNeeded();
  const server = createServer(TESTNET);
  for (const [i, ref] of evidence.packages.entries()) {
    const { count } = await readRecord(server, evidence.registry, ref);
    const text = new RegExp(`\\. ${count || "No"} incidents? so far$`);
    await expect(page.locator(`#record-${i}`)).toHaveText(text, ANSWER);
  }
});

test("without testnet, the page says so and the recording still plays", async ({
  context,
  page,
  problems,
}) => {
  await context.route(/stellar\.org/, (route) => route.abort());
  await page.goto(DEMO);
  await page.locator("#tiles").scrollIntoViewIfNeeded();
  await expect(page.locator("#proof-answer")).toContainText("does not answer right now");
  await page.locator("#status").scrollIntoViewIfNeeded();
  await expect(page.locator("#watcher-0")).toHaveText("Testnet does not answer right now");
  await page.locator(".board").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Play the recording again" }).click();
  await expect(page.locator(".board")).toHaveAttribute("data-steps", /settled/, ANSWER);
  problems.length = 0;
});

/** Answers like the Varial extension with a key of this test. Its messages keep the old name. */
async function installVarial(context, key) {
  await context.exposeFunction("signLikeVarial", (entry) =>
    toBase64(key.sign(hash(fromBase64(entry)))),
  );
  await context.addInitScript(
    ([address, networkPassphrase]) => {
      window.addEventListener("message", async ({ source, data }) => {
        if (source !== window || data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const answers = {
          REQUEST_CONNECTION_STATUS: { isConnected: true },
          REQUEST_ACCESS: { publicKey: address },
          REQUEST_NETWORK_DETAILS: { networkDetails: { network: "TESTNET", networkPassphrase } },
        };
        const answer =
          data.type === "SUBMIT_AUTH_ENTRY"
            ? {
                signedAuthEntry: await window.signLikeVarial(data.entryXdr),
                signerAddress: address,
              }
            : answers[data.type];
        window.postMessage({
          source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
          messagedId: data.messageId,
          ...answer,
        });
      });
    },
    [key.publicKey(), Networks.TESTNET],
  );
}

/** Changes answers of the RPC to one method. Give null to take the change back. */
async function changeRpc(context) {
  const changes = {};
  await context.route("https://soroban-testnet.stellar.org/**", async (route) => {
    const change = changes[route.request().postDataJSON()?.method];
    if (!change) return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: change(await response.json()) });
  });
  return changes;
}

/** What the registry would store about a package with an open incident. */
const withOpenIncident = (answer) => {
  const flag = "0000000f000000046f70656e00000000";
  for (const entry of answer.result.entries) {
    const hex = Buffer.from(entry.xdr, "base64").toString("hex");
    const open = hex.replace(`${flag}00000000`, `${flag}00000001`);
    entry.xdr = Buffer.from(open, "hex").toString("base64");
  }
  return answer;
};

test("a vault with Varial and a passkey pays someone new only with both", async ({
  context,
  page,
}) => {
  test.setTimeout(2 * LIVE);
  await installVarial(context, Keypair.random());
  const changes = await changeRpc(context);
  // The test needs a moment to carry the passkey from one approval window to the next.
  await context.addInitScript((origin) => {
    if (location.origin !== origin) return;
    const close = window.close.bind(window);
    window.close = () => setTimeout(close, 1_500);
  }, APPROVE);
  await page.goto(`${DEMO}/#vault`);
  const step = (title) =>
    page.locator("#vault-steps li").filter({ has: page.getByRole("heading", { name: title }) });
  // The title of a step opens it, and the button below may have the same words.
  const press = (name) => page.locator(".fold").getByRole("button", { name }).click();
  const account = page.locator("#own");
  await expect(account.locator("dd")).toHaveText(["Not connected", "Not created", "No vault yet", "Not sent yet"]);

  await press("Connect Varial");
  await expect(step("Connect Varial")).toContainText("First device: G", ANSWER);

  const [creation] = await Promise.all([context.waitForEvent("page"), press("Create passkey")]);
  const { session, authenticatorId } = await addPasskeyDevice(creation);
  await creation.getByRole("button", { name: "Create passkey" }).click();
  await creation.getByRole("button", { name: "Keep this one" }).click();
  await expect(step("Create the second device")).toContainText("Second device:");
  const { credentials } = await session.send("WebAuthn.getCredentials", { authenticatorId });
  expect(credentials).toHaveLength(1);

  await press("Build vault");
  await expect(step("Build the vault")).toContainText("Your vault: C", { timeout: 60_000 });
  await expect(account.locator("dd")).toHaveText(["Varial", "Passkey", "100 a day", "Not sent yet"]);
  await expect(account.locator("b")).toHaveText("2,000");

  const payments = step("Pay 500 test XLM");
  await press("To the saved recipient, one device");
  await expect(payments).toContainText("Paid 500", { timeout: 40_000 });
  await expect(account.locator("b")).toHaveText("1,500");
  await press("To someone new, one device");
  await expect(payments).toContainText("The vault refuses", { timeout: 40_000 });
  await expect(account.locator("dd").last()).toHaveText("Refused");
  await expect(account.locator("b")).toHaveText("1,500");

  const approveWithPasskey = async (button, title) => {
    const [signing] = await Promise.all([context.waitForEvent("page"), button.click()]);
    const device = await addPasskeyDevice(signing);
    await device.session.send("WebAuthn.addCredential", {
      authenticatorId: device.authenticatorId,
      credential: credentials[0],
    });
    await expect(signing.getByRole("heading")).toHaveText(title, { timeout: 40_000 });
    await signing.getByRole("button", { name: "Approve with passkey" }).click();
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  await approveWithPasskey(button("To someone new, both devices"), "Pay 500.00 test XLM");
  await expect(payments).toContainText("Paid 500", { timeout: 40_000 });
  await expect(account.locator("b")).toHaveText("1,000");
  await expect(account.locator("dd").last()).toHaveText("Paid");

  // One device announces two payments. Both are taken back, one alone and one with everything.
  const larger = step("Announce a larger payment");
  const waiting = page.locator(".waiting-payments");
  await button("Announce a larger payment").click();
  await expect(waiting).toBeEmpty();
  await button("Announce 500, one device").click();
  await expect(larger).toContainText("Announced.", { timeout: 60_000 });
  await expect(waiting.locator("li")).toHaveText([/^500 test XLM to G.*One device can send it from/]);

  // An empty list and an unreadable one must not look alike.
  changes.getEvents = ({ id }) => ({ jsonrpc: "2.0", id, error: { code: -32600, message: "gone" } });
  changes.getLedgerEntries = withOpenIncident;
  await button("Announce 500, one device").click();
  await expect(larger).toContainText("Announced.", { timeout: 60_000 });
  await expect(waiting).toContainText("could not be read");
  changes.getEvents = null;
  await button("Read the list again").click();
  await expect(waiting.locator("li")).toHaveCount(2, ANSWER);
  await expect(button("Cancel everything waiting")).toBeDisabled();
  await expect(waiting).toContainText("has an open incident");
  changes.getLedgerEntries = null;

  await approveWithPasskey(button("Cancel it").first(), "Cancel the waiting payment of 500.00");
  await expect(larger).toContainText("Cancelled.", { timeout: 40_000 });
  await expect(waiting.locator("li")).toHaveCount(1);
  await approveWithPasskey(
    button("Cancel everything waiting"),
    "Unlock the vault and cancel what waits",
  );
  await expect(larger).toContainText("Everything that waited is cancelled.", { timeout: 40_000 });
  await expect(waiting).toBeEmpty();
  await expect(account.locator("b")).toHaveText("1,000");
});
