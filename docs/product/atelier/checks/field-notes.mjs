// Browser-only fictional journeys through Field Notes, second edition.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const base =
  (process.env.GALLERY || "http://127.0.0.1:4389").replace(/\/$/, "") + "/";
const evidence = fileURLToPath(new URL("../evidence/", import.meta.url));
const results = [];
const checks = [
  "First page, caret, recording setup and Escape",
  "Personal page kept apart from the sample call",
  "Second private page and original note reopened from Home",
  "First postcard kept as a note with no Mail insertion",
  "Live dictation, excluded mic, Undo and cancelled insertion",
  "Recovery on Home, explicit retry and private text excluded from export",
  "Saved recording opens the cited turn",
  "Original and revised panes, theme, reduced motion and restart",
  "Narrow window and appearance menu",
];
async function run(browser, width) {
  const engine = browser.browserType().name();
  const reduced = width === 820;
  const p = await browser.newPage({
    viewport: { width, height: reduced ? 640 : 920 },
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  p.setDefaultTimeout(5200);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const rows = [];
  const mark = async () => {
    assert.deepEqual(errors, []);
    for (const el of await p.locator(".stage").all())
      assert(
        await el.evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
        "Width of the stage",
      );
    rows.push(checks[rows.length]);
  };
  const btn = (name, el = p) => el.getByRole("button", { name, exact: true });
  const nav = (name) => btn(name, p.locator(".proto-nav")).click();
  const voice = (key) => p.locator('[data-voice="' + key + '"]');
  const meeting = (key) => p.locator('[data-meeting="' + key + '"]');
  const note = p.getByLabel("Private meeting note", { exact: true });
  const selection = (el) =>
    el.evaluate((n) => [
      document.activeElement === n,
      n.selectionStart,
      n.selectionEnd,
    ]);
  const start = async (step) => {
    await p.goto("about:blank");
    await p.goto(base + "#/A1/" + step);
    await p.locator(".sim .stage").waitFor();
    await p.evaluate(() => document.fonts.ready);
  };
  const photo = async (name, target = p.locator(".sim")) => {
    if (width !== 1360 || engine !== "chromium" || !process.env.STILLS) return;
    await p.mouse.move(8, 3);
    await p.waitForTimeout(550);
    const opts = {
      path: evidence + "a1-" + name + ".jpg",
      quality: 94,
      caret: "hide",
    };
    await target.screenshot(opts);
  };
  const first = "Ask about the linen cover.";
  const second = "Check the reading lamp.";
  try {
    await start("welcome");
    await photo("welcome");
    if (reduced || (process.env.STILLS && engine === "chromium")) {
      await btn("Toggle appearance").click();
      await photo("dusk");
      if (!reduced) await btn("Toggle appearance").click();
    }
    const line = p.getByLabel("First line of a private note");
    await line.fill(first);
    await line.press("ArrowLeft");
    await line.press("Enter");
    await note.waitFor();
    assert.equal(await note.inputValue(), first);
    assert.deepEqual(await selection(note), [
      true,
      first.length - 1,
      first.length - 1,
    ]);
    assert.equal(await p.getByLabel("Meeting title").inputValue(), "");
    await meeting("setup").click();
    await meeting("deny").click();
    await meeting("both").click();
    assert(await meeting("record").isDisabled());
    await p.keyboard.press("Escape");
    await btn("How it works").waitFor();
    assert.deepEqual(await selection(note), [
      true,
      first.length - 1,
      first.length - 1,
    ]);
    await mark();
    await nav("Home");
    await btn("Try the sample calendar").click();
    await p.locator('[data-action="join"]').click();
    assert.equal(await note.inputValue(), "");
    assert.equal(
      await p.getByLabel("Meeting title").inputValue(),
      "Launch review",
    );
    assert.equal(await p.locator(".n-capture").count(), 0);
    await mark();
    await nav("Home");
    await btn("New note").click();
    const extra = p.getByLabel("Start a private note", { exact: true });
    await extra.fill(second);
    await extra.press("Enter");
    await p.locator(".rv").waitFor();
    await nav("Home");
    await p.locator(".fn-page").filter({ hasText: first }).click();
    await p.locator(".rv").waitFor();
    assert.equal(await p.locator(".rv textarea").first().inputValue(), first);
    assert.equal(await p.locator(".rv .rv-cue").count(), 0);
    await mark();
    await start("practice");
    await voice("key").click();
    await voice("keep").waitFor();
    await voice("field").fill(second);
    await voice("keep").click();
    assert.equal(await note.inputValue(), second);
    await nav("Dictate");
    assert.equal(
      await voice("field").inputValue(),
      "Hi Mira,\n\nThanks,\nAlex",
    );
    await mark();
    await start("recording");
    await photo("recording");
    const original = await note.inputValue();
    await note.focus();
    await note.press("Meta+ArrowRight");
    assert.deepEqual(await selection(note), [
      true,
      original.length,
      original.length,
    ]);
    await btn("Dictate here").click();
    await p.getByText("Mute your call before dictating privately.").waitFor();
    await voice("key").hover();
    await p.mouse.down();
    await meeting("status").getByText("Meeting mic excluded").waitFor();
    await p.getByText("Dictating · Call mute unchanged").waitFor();
    await photo("dictating");
    assert.equal(
      await p
        .getByLabel("Excluded mic", { exact: true })
        .evaluate((m) => m.value),
      0,
    );
    await p.mouse.up();
    await voice("undo").waitFor();
    assert.equal(
      await note.inputValue(),
      original + " We’re moving the launch to Monday.",
    );
    await voice("undo").click();
    assert.equal(await note.inputValue(), original);
    await voice("fault").selectOption("slow");
    await voice("key").click();
    await voice("cancel").click();
    assert.equal(await note.inputValue(), original);
    await mark();
    await voice("fault").selectOption("failure");
    await voice("key").click();
    await voice("retry").waitFor();
    await nav("Home");
    await p
      .locator(".h-alert")
      .filter({ hasText: "Text didn’t insert" })
      .click();
    await voice("retry").click();
    await voice("undo").waitFor();
    assert.equal(
      await note.inputValue(),
      original + " Can you check the estimate?",
    );
    await meeting("stop").click();
    await meeting("promise").click();
    await p
      .locator(".rv-cue[data-focus=true]")
      .filter({ hasText: "Thursday" })
      .waitFor();
    await btn("Export", p.locator(".rv")).click();
    const draft = await p
      .getByLabel("Follow-up draft", { exact: true })
      .inputValue();
    assert(!draft.includes("estimate?") && !draft.includes(original));
    await mark();
    await start("saved");
    await meeting("process").click();
    await meeting("promise").click();
    await p
      .locator(".rv-cue[data-focus=true]")
      .filter({ hasText: "Thursday" })
      .waitFor();
    await mark();
    await start("home");
    await photo("home");
    await start("postcard");
    await photo("postcard");
    await start("review");
    await photo("review");
    await p.goto(base + "#/compare/Previous/A1/welcome");
    const originalFrame = p.frameLocator("iframe.fn-previous");
    await originalFrame.locator(".wA1").waitFor();
    await photo("editions", p);
    await btn("Toggle appearance").click();
    const dark = await p.locator(".sim").getAttribute("data-dark");
    await originalFrame.locator('.sim[data-dark="' + dark + '"]').waitFor();
    if (!reduced) await btn("Reduce motion").click();
    await originalFrame.locator('.sim[data-quiet="true"]').waitFor();
    await btn("Try voice typing", originalFrame).click();
    await originalFrame.locator(".v-stage").waitFor();
    assert(await line.isVisible());
    await btn("Reset panel").first().click();
    await originalFrame.locator(".wA1").waitFor();
    await p.getByLabel("Preview stage").selectOption("recording");
    await originalFrame.locator(".n-capture").waitFor();
    await meeting("pause").click();
    await p.locator('[data-capture="paused"]').waitFor();
    await originalFrame.locator('[data-capture="recording"]').waitFor();
    await mark();
    await p.setViewportSize({ width: 390, height: 830 });
    await start("welcome");
    await btn("Simulation options").click();
    await btn("Switch appearance").click();
    assert.equal(await line.isVisible(), true);
    assert(
      await p
        .locator(".stage")
        .evaluate((n) => n.scrollHeight <= n.clientHeight + 1),
    );
    await mark();
    console.log(engine, width, rows.length, "passed");
    results.push({ engine, width, reduced, passed: rows.length });
  } catch (error) {
    console.error(
      engine,
      width,
      checks[rows.length],
      error.message.slice(0, 460),
      await p
        .locator(".stage")
        .first()
        .innerText({ timeout: 400 })
        .catch(() => p.url()),
    );
    process.exitCode = 1;
  } finally {
    await p.close();
  }
}
await Promise.all(
  [chromium, webkit].map(async (engine) => {
    const b = await engine.launch();
    try {
      await Promise.all([820, 1360].map((w) => run(b, w)));
    } finally {
      await b.close();
    }
  }),
);
if (!process.exitCode)
  writeFileSync(
    new URL("field-notes.json", import.meta.url),
    JSON.stringify(
      {
        scope: "Scripted browser checks. Fictional content only.",
        checks,
        results: results.sort(
          (a, b) => a.engine.localeCompare(b.engine) || a.width - b.width,
        ),
      },
      null,
      2,
    ) + "\n",
  );
