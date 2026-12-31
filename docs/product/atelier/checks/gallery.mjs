// A new Playwright browser context keeps the reviewer's choices and notes untouched.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { readFile } from "node:fs/promises";
const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
const base =
  (process.env.GALLERY || "http://127.0.0.1:4389").replace(/\/$/, "") + "/";
const browser = await engine.launch();
const checks = [];
const check = async (name, test, width = 1360) => {
  const p = await browser.newPage({
    viewport: { width, height: width < 900 ? 640 : 920 },
    acceptDownloads: true,
  });
  const errors = [];
  p.setDefaultTimeout(3000);
  p.on("pageerror", (e) => errors.push(e.message));
  const button = (name, scope = p) =>
    scope.getByRole("button", { name, exact: true });
  const link = (name, scope = p) =>
    scope.getByRole("link", { name, exact: true });
  const pick = (name, scope = p) =>
    scope.getByRole("combobox", { name, exact: true });
  const open = async (path = "") => {
    await p.goto(base + "#/" + path);
  };
  const tile = (id) =>
    p
      .locator(".g-tile")
      .filter({ has: button("Compare " + id) })
      .first();
  const route = async (path) => {
    await p.locator('.g-field .sim[data-route="' + path + '"]').waitFor();
  };
  try {
    await test({ p, button, link, pick, open, tile, route });
    assert.deepEqual(errors, []);
    checks.push(name);
    console.log("✓", name);
  } catch (e) {
    process.exitCode = 1;
    console.error("×", name, e.message.slice(0, 390), p.url());
  } finally {
    await p.close();
  }
};
await check(
  "Stage and direction filters survive reload",
  async ({ p, open, pick, button, tile }) => {
    await open();
    await button("B · Field Notes").click();
    await pick("Preview stage").selectOption("recording");
    await p.reload();
    assert.equal(await pick("Preview stage").inputValue(), "recording");
    assert.equal(await p.locator(".g-tile").count(), 3);
    assert.equal(
      await tile("B3").locator(".g-hit").getAttribute("href"),
      "#/B3/recording",
    );
    await button("All nine").click();
    assert.equal(await p.locator(".g-tile").count(), 9);
  },
);
await check(
  "Two saved checkpoints keep independent notes and export to JSON",
  async ({ open, p, button, pick, tile, link }) => {
    await open();
    await button("Save to shortlist", tile("A1")).click();
    await pick("Preview stage").selectOption("sample");
    await button("Save to shortlist", tile("A1")).click();
    await link("Shortlist · 2").click();
    const notes = p.getByLabel("Notes for A1");
    await notes.first().fill("F1 · First visit");
    await notes.last().fill("F3 · Verified Monday");
    await p.reload();
    assert.equal(await notes.last().inputValue(), "F3 · Verified Monday");
    await button("Sample lesson").click();
    assert.equal(await notes.count(), 1);
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      link("Export choices").click(),
    ]);
    assert.equal(download.suggestedFilename(), "SilkScribe-shortlist.json");
    assert.deepEqual(
      JSON.parse(await readFile(await download.path(), "utf8")),
      [
        {
          id: "A1",
          step: "welcome",
          title: "Field Notes",
          workflow: "First impression",
          note: "F1 · First visit",
        },
        {
          id: "A1",
          step: "sample",
          title: "Field Notes",
          workflow: "Sample lesson",
          note: "F3 · Verified Monday",
        },
      ],
    );
  },
);
await check(
  "Removing last filtered favorite shows remaining saved work",
  async ({ open, p, button, pick, tile, link }) => {
    await open();
    await button("Save to shortlist", tile("A2")).click();
    await pick("Preview stage").selectOption("sample");
    await button("Save to shortlist", tile("B3")).click();
    await link("Shortlist · 2").click();
    await button("Sample lesson").click();
    await button("Remove from shortlist").click();
    await p.locator(".g-tile").waitFor();
    assert.equal(await p.getByLabel("Notes for A2").count(), 1);
  },
);
await check(
  "Linked comparison deep link, reference frame, independent stage and reset",
  async ({ p, open, button, pick, tile, link }) => {
    await open();
    await button("Compare A3", tile("A3")).click();
    const panels = p.locator(".g-pair");
    await pick("Design direction", panels.first()).selectOption("Original");
    await pick("Preview stage").selectOption("sample");
    await p.waitForURL("**/#/compare/Original/A1/sample");
    await p.reload();
    await p.locator(".g-original img").evaluate((el) => el.decode());
    await p.locator(".sm-lesson").waitFor();
    assert.equal(
      await link("Open full size").getAttribute("href"),
      "#/A1/sample",
    );
    await button("Linked stages").click();
    await pick("Panel stage", panels.first()).selectOption("practice");
    await p
      .locator('.g-original img[src="evidence/practice.jpg"]')
      .evaluate((el) => el.decode());
    await button("Skip to questions").click();
    await p.locator(".sm-qa").waitFor();
    await button("Reset panel").click();
    await p.locator(".sm-clip").waitFor();
    await button("Independent").click();
    await button("Reset both").click();
    await p.locator(".sm-clip").waitFor();
    assert.equal(await pick("Preview stage").inputValue(), "sample");
  },
);
for (const resetFirst of [false, true])
  await check(
    "Resume a saved draft" +
      (resetFirst ? " after restarting another scenario" : ""),
    async ({ open, link, button, p, tile, route }) => {
      await open("B3/welcome");
      const field = p.getByLabel("Start a private note", { exact: true });
      await field.fill("F2 · Sam’s agenda");
      await button("Keep writing").click();
      await route("note");
      await link("Gallery").click();
      if (resetFirst) {
        await tile("A1").locator(".g-hit").click();
        await route("welcome");
        await button("Restart scenario").click();
        await link("Gallery").click();
      }
      await tile("B3").locator(".g-resume").click();
      await route("note");
      const stored = await p.evaluate(() =>
        JSON.parse(localStorage.getItem("atelier.2.session.B3")),
      );
      assert.equal(stored.note, "F2 · Sam’s agenda");
    },
  );
await check(
  "Compact layout, motion, theme and draft reset leave favorite intact",
  async ({ open, button, p, link, tile }) => {
    await open("B3/welcome");
    await p
      .getByLabel("Start a private note", { exact: true })
      .fill("Temporary draft");
    await button("Save to shortlist").click();
    await button("Simulation options").click();
    await button("Toggle motion").click();
    await button("Toggle appearance").click();
    await p.locator('.sim[data-quiet="true"][data-dark="true"]').waitFor();
    await button("Restart scenario").click();
    assert.equal(
      await p.getByLabel("Start a private note", { exact: true }).inputValue(),
      "",
    );
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.locator('.g-bar a[href="#/"]').click();
    await link("Shortlist · 1").click();
    assert.equal(await tile("B3").count(), 1);
  },
  820,
);
await check(
  "Opening the guide keeps hints closed and updates checkpoints for every direction",
  async ({ open, p, link }) => {
    await open();
    await link("Review guide").click();
    const select = p.getByLabel("Choose a direction");
    await select.waitFor();
    assert.equal(await p.locator(".goal details").count(), 16);
    assert.equal(await p.locator("details[open]").count(), 0);
    for (const id of "A1 A2 A3 B1 B2 B3 C1 C2 C3".split(" ")) {
      await select.selectOption(id);
      const hrefs = await p
        .locator("a[data-step]")
        .evaluateAll((el) => el.map((a) => a.getAttribute("href")));
      assert.ok(hrefs.every((href) => href.includes("/" + id + "/")));
      assert.equal(
        hrefs.filter((href) => href.includes("compare/Original")).length,
        17,
      );
      assert.equal(new Set(hrefs.map((url) => url.split("/").pop())).size, 18);
    }
    for (const width of [375, 820, 1360]) {
      await p.setViewportSize({ width, height: 820 });
      await p
        .locator("details")
        .evaluateAll((items) => items.forEach((item) => (item.open = true)));
      await p.evaluate(() => document.fonts.ready);
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await p.reload();
    assert.equal(await select.inputValue(), "C3");
    const f3 = p.locator(".goal details").nth(2);
    await f3.locator("summary").click();
    await link("Compare with 1.3.8", f3).click();
    await p.waitForURL("**/index.html#/compare/Original/C3/sample");
    await p.locator(".sm-lesson").waitFor();
    await p.locator(".g-original img").evaluate((el) => el.decode());
  },
);
await check(
  "Sliders delay a settings read and preserve the draft through retry",
  async ({ open, p, button }) => {
    await open("B3/welcome");
    await button("Simulate conditions").click();
    await button("Delay & fail settings read").click();
    await p.getByText("Opening settings… You can write.").waitFor();
    const field = p.getByLabel("Start a private note", { exact: true });
    await field.fill("F2 · Keep these words");
    await p.getByText("Settings unavailable. Writing is saved here.").waitFor();
    await button("Retry").click();
    assert.equal(await field.inputValue(), "F2 · Keep these words");
    assert.equal(await button("Retry").count(), 0);
  },
  820,
);
await browser.close();
console.log(engine.name(), checks.length, "gallery checks passed");
