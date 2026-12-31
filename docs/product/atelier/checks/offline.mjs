// Open the packaged files with the browser network disabled.
import { chromium, webkit } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root = new URL("../", import.meta.url);
const runs = JSON.parse(
  readFileSync(new URL("checks/results.json", root)),
).results;
const ids = [...new Set(runs.map((t) => t.id))];
assert.equal(ids.length, 9);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  const p = await browser.newPage({
    offline: engine === chromium,
    viewport: { width: 1360, height: 920 },
  });
  // WebKit offline mode blocks even file: navigation. Block network URLs instead.
  await p.route(/^https?:/, (r) => r.abort());
  const errors = [];
  p.setDefaultTimeout(4800);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("requestfailed", (r) => {
    if (
      r.failure().errorText.indexOf("cancel") < 0 &&
      !/cancel|abort/i.test(r.failure().errorText)
    )
      errors.push([r.url().slice(-65), r.failure().errorText]);
  });
  async function open(file) {
    await p.goto(new URL(file, root).href);
    if (ids.includes(file.split(".")[0]))
      await p.waitForURL(
        new URL("index.html#/" + file.split(".")[0], root).href,
      );
    await p.evaluate(() => document.fonts.ready);
  }
  async function links() {
    const items = await p
      .locator("a[href],img[src],script[src],video[src],link[href]")
      .evaluateAll((els) => els.map((e) => e.href || e.src));
    for (const item of items) {
      if (!item?.startsWith("file:")) continue;
      assert.ok(existsSync(fileURLToPath(item)), "Missing " + item);
    }
  }
  try {
    for (const id of ids) {
      await open(id + ".html");
      await p.locator(".sim[data-id=" + id + "] .welcome").waitFor();
      assert.equal(await p.locator(".sim").count(), 1);
    }
    await open("index.html");
    await p.locator(".g-grid").waitFor();
    const select = p.getByLabel("Preview stage");
    const stages = await select
      .locator("option")
      .evaluateAll((els) => els.map((e) => e.value));
    assert.equal(stages.length, 18);
    for (const stage of stages) {
      await select.selectOption(stage);
      assert.equal(await p.locator(".g-tile").count(), 9);
      if (stage !== "welcome") {
        await p.locator(".g-framed img").evaluateAll((els) =>
          Promise.all(
            els.map((img) => {
              img.loading = "eager";
              return img.decode();
            }),
          ),
        );
        assert.equal(await p.locator(".g-framed img").count(), 9);
      }
      await links();
    }
    await p.locator(".g-tile").first().getByLabel("Save to shortlist").click();
    await p.locator('a[href="#/favorites"]').first().click();
    await p.getByRole("button", { name: "Change", exact: true }).click();
    await p.getByLabel("Notes for A1").first().fill("Move writing up");
    const record = JSON.parse(
      decodeURIComponent(
        (await p.getByText("Export choices").getAttribute("href")).split(
          ",",
        )[1],
      ),
    );
    assert.equal(record[0].decision, "Change");
    assert.equal(record[0].note, "Move writing up");
    for (const stage of stages) {
      await open("index.html#/compare/Original/A1/" + stage);
      await p.locator(".g-original img").evaluate((img) => img.decode());
      await links();
    }
    for (const stage of stages) {
      await open("index.html#/compare/Previous/A1/" + stage);
      const old = p.frameLocator("iframe.fn-previous");
      await old.locator(".sim[data-id=A1] .stage").waitFor();
      await p
        .locator(".g-pair")
        .last()
        .locator(".sim[data-id=A1] .stage")
        .waitFor();
      await links();
    }
    await open("index.html#/compare/Previous/A1/welcome");
    await p.getByLabel("Toggle appearance").first().click();
    await p
      .frameLocator("iframe.fn-previous")
      .locator(".sim[data-dark=true]")
      .waitFor();
    await p.locator(".wA1").evaluate(async (el) => {
      const url = getComputedStyle(el, "::before").backgroundImage.split(
        '"',
      )[1];
      if (!url.endsWith("dusk.webp")) throw Error("Missing dusk artwork");
      const img = new Image();
      img.src = url;
      await img.decode();
    });
    for (const filename of [
      "index.html",
      "guide.html",
      "recommendation.html",
      "audit.html",
    ]) {
      await open(filename);
      await links();
      for (const w of [390, 820, 1360]) {
        await p.setViewportSize({ width: w, height: 845 });
        if (filename === "recommendation.html")
          await p
            .locator(".more")
            .evaluateAll((nodes) => nodes.forEach((el) => (el.open = true)));
        const excess = await p.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        assert.ok(
          excess <= 1,
          filename + " width " + w + " overflow by " + excess + "px",
        );
      }
    }
    await open("recommendation.html");
    const buttons = p.locator("button[data-index]");
    assert.equal(await buttons.count(), 144);
    assert.equal(await p.locator(".ballot details").count(), 9);
    for (const id of ids) {
      await p.locator("#" + id + " summary").click();
      await p.locator("#" + id + " img").evaluate((e) => {
        e.loading = "eager";
        return e.decode();
      });
    }
    await buttons.last().click();
    assert.ok((await p.locator("#readout").innerText()).includes("C3"));
    assert.equal(
      await p.locator("#readout .run").getAttribute("href"),
      "index.html#/C3/library",
    );
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "offline OK · 9 deep links, 18 stages, 153 preview images, 18 baseline images, both A1 editions, shortlist export and 144 results",
    );
  } finally {
    await browser.close();
  }
}
