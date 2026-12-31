/**
 * Fictional transcript, playback and model downloads in the gallery only.
 * Run with node docs/product/atelier/checks/review.mjs. Set BROWSER=webkit
 * for a second engine, IDS="A1 B3" for a subset, or GALLERY for another port.
 */
import assert from "node:assert/strict";
import { writeFileSync, readFileSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";
const browserName = process.env.BROWSER || "chromium";
const browser = await (browserName === "webkit" ? webkit : chromium).launch();
const gallery = process.env.GALLERY || "http://127.0.0.1:4389";
const all = "A1 A2 A3 B1 B2 B3 C1 C2 C3";
const ids = (process.env.IDS || all).trim().split(/\s+/);
const ev = {},
  errors = [];
const reference = readFileSync(
  new URL("../../examples/launch-review.vtt", import.meta.url),
  "utf8",
).trim();
const privateMarker = "Bring the blue print sample.";
async function scenario(id, index) {
  const results = (ev[id] ??= {});
  const compact = index % 2 === 0;
  const page = await browser.newPage({
    viewport: compact
      ? { width: 820, height: 640 }
      : { width: 1360, height: 920 },
    reducedMotion: compact ? "reduce" : "no-preference",
  });
  page.setDefaultTimeout(7500);
  const err = [];
  page.on("pageerror", (e) => err.push(e.message));
  const visit = async (route) => {
    await page.goto(gallery + "/#/" + id + "/" + route);
    await page.locator('.sim[data-route="' + route + '"] .rv').waitFor();
  };
  const rv = page.locator(".rv");
  const btn = (name, root = rv) =>
    root.getByRole("button", { name, exact: typeof name === "string" });
  const click = (name, root) => btn(name, root).click();
  const field = (name) => rv.getByLabel(name, { exact: true });
  const verifyLayout = async () => {
    const overflowing = await page
      .locator(".stage,.rv,.rv-paper,.rv-body")
      .evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
      );
    assert.deepEqual(
      overflowing,
      [],
      "Horizontal overflow in " + JSON.stringify(overflowing),
    );
  };
  const nav = (name) => click(name, page.locator(".proto-nav"));
  const test = async (key, evidence, fn) => {
    await fn();
    assert.deepEqual(err, []);
    results[key] = { status: "pass", evidence };
  };
  try {
    await test(
      "R1",
      "Resumed Flex after going offline, with mic access off. One playable M4A, one offline VTT and three matching timed cues.",
      async () => {
        await visit("import");
        if (!compact) await page.getByLabel("Toggle appearance").click();
        await verifyLayout();
        await nav("Library");
        assert.equal(await rv.locator(".rv-index").count(), 0);
        await field("Search library").fill("budget");
        assert.equal(await rv.locator(".rv-record").count(), 0);
        await field("Search library").press("Escape");
        await nav("Import");
        await field("Import language").selectOption("Original");
        await click(/Download Flex/);
        await rv.locator("progress").waitFor();
        await click("Pause download");
        const value = await rv.locator("progress").getAttribute("value");
        await page.waitForTimeout(330);
        assert.equal(await rv.locator("progress").getAttribute("value"), value);
        await nav("Expand navigation");
        await nav("Settings");
        assert.ok(await btn("Allow microphone", page).isVisible());
        assert.equal(
          await page.getByLabel("Recording language").inputValue(),
          "English",
        );
        await click("Go offline", page);
        await nav("Import");
        assert.equal(await rv.locator("progress").getAttribute("value"), value);
        await click("Reconnect to download");
        await click("Resume download");
        await click("Import audio");
        await rv.getByRole("heading", { name: /Launch interview/ }).waitFor();
        await verifyLayout();
        assert.equal(await rv.locator(".rv-translation").count(), 0);
        await click("Play excerpts");
        await click("Pause playback");
        await field("Playback position").press("Home");
        assert.equal(await field("Playback position").inputValue(), "0");
        await click("Library");
        await nav("Settings");
        await click("Go offline", page);
        await nav("Import");
        await click(/Timed transcript/);
        await click("Import transcript");
        await rv.getByRole("heading", { name: /Launch captions/ }).waitFor();
        assert.equal(await btn("Play excerpts").count(), 0);
        await click("Export");
        await field("Export format").selectOption("Subtitles");
        assert.equal((await rv.locator("pre").innerText()).trim(), reference);
        await verifyLayout();
        await click("Library");
        assert.equal(
          await rv
            .locator(".rv-record-open")
            .filter({ hasText: "Launch interview" })
            .count(),
          1,
        );
        assert.equal(
          await rv
            .locator(".rv-record-open")
            .filter({ hasText: "Launch captions" })
            .count(),
          1,
        );
        await click("Import");
        await click(/Audio interview/);
        await click("Open existing note");
        await rv.getByRole("heading", { name: /Launch interview/ }).waitFor();
        await click("Transcript");
        assert.equal(await rv.locator(".rv-translation").count(), 0);
      },
    );
    await test(
      "R2",
      "Corrected and reassigned 07:46. Undo and reapply preserved the overlapping 07:49 turn and the original wording.",
      async () => {
        await visit("review");
        await verifyLayout();
        await click("Transcript");
        const cues = rv.locator(".rv-cue");
        const previous = await cues.nth(3).innerText();
        await click(/Go to 07:49/);
        await click("Play excerpts");
        assert.match(await rv.locator(".rv-player").innerText(), /Two voices/);
        assert.equal(await rv.locator(".rv-cue[data-active=true]").count(), 0);
        await click("Pause playback");
        if (id === "B2") {
          await click("Dev", rv.locator(".rv-people"));
          assert.equal(await cues.count(), 1);
          await click("Dev", rv.locator(".rv-people"));
        }
        if (id === "C2") {
          await click(/06:42/, rv.locator(".rv-chapters"));
          assert.match(
            await rv.locator(".rv-cue[data-focus=true]").innerText(),
            /budget/,
          );
        }
        await click("Check translation");
        await field("Speaker").fill("Asha");
        await click(/Use “review/);
        await click("Save correction");
        const corrected = async () => {
          assert.match(await cues.nth(2).innerText(), /Asha/);
          assert.match(
            await cues.nth(2).innerText(),
            /review is still pending/,
          );
          assert.equal(await cues.nth(3).innerText(), previous);
        };
        await corrected();
        await click("Undo");
        assert.match(await cues.nth(2).innerText(), /Speaker 4/);
        assert.match(await cues.nth(2).innerText(), /has passed review/);
        await click("Reapply");
        await corrected();
        await cues.nth(2).locator("summary").click();
        assert.match(await cues.nth(2).innerText(), /has passed review/);
        await verifyLayout();
      },
    );
    await test(
      "R3",
      "Pending budget, Sam and Thursday linked to the source. Draft marked stale after correction. Private marker excluded by default.",
      async () => {
        if (id === "A2" || id === "C1") {
          await btn("Transcript").press(id === "A2" ? "Alt+3" : "Alt+1");
          assert.equal(await btn("Ask").getAttribute("aria-pressed"), "true");
        } else await click("Ask");
        await click("Was the budget approved?");
        assert.match(await rv.locator(".rv-reply").innerText(), /pending/);
        await click("Who will send the plan?");
        const reply = rv.locator(".rv-reply");
        assert.match(await reply.innerText(), /Sam .*Thursday/);
        await click(/09:05/, reply);
        assert.match(
          await rv.locator(".rv-cue[data-focus=true]").innerText(),
          /Thursday/,
        );
        await click("Private");
        await field("Your private notes").fill(privateMarker);
        if (id === "B3") {
          await field("Your private notes").press("ArrowLeft");
          const cursor = await field("Your private notes").evaluate(
            (el) => el.selectionStart,
          );
          await click(/Decision.*04:18/);
          await click("Back to my writing");
          assert.equal(
            await field("Your private notes").evaluate(
              (el) => el.selectionStart,
            ),
            cursor,
          );
        }
        await click("Export");
        const draft = field("Follow-up draft");
        assert.ok(!(await draft.inputValue()).includes(privateMarker));
        await click("Keep draft");
        await click(/Decision · 04:18/);
        assert.match(
          await rv.locator(".rv-cue[data-focus=true]").innerText(),
          /Mira/,
        );
        await click("Back to my draft");
        await click("Transcript");
        await click("Edit passage at 04:18");
        await field("Spoken words").fill(
          "Can we move the launch from Friday to Monday?",
        );
        await click("Save correction");
        await click("Export");
        assert.ok(await btn("Keep draft").isDisabled());
        await click("Refresh from sources");
        assert.match(await draft.inputValue(), /Source changed/);
        await click("Restore previous draft");
        assert.ok(await btn("Keep draft").isDisabled());
        await click("Refresh from sources");
        const include = field("Include my private notes this time");
        await include.check();
        assert.ok(
          (await rv.locator(".ss-letter").innerText()).includes(privateMarker),
        );
        await field("Export format").selectOption("Transcript");
        assert.ok(
          !(await rv.locator("pre").innerText()).includes(privateMarker),
        );
        await verifyLayout();
      },
    );
    await test(
      "R4",
      "Searched to 04:18, filed and pinned, trashed and restored. Correction, private note and folder survived. Reversed the privacy toggle.",
      async () => {
        await click("Library");
        const search = field("Search library");
        await search.fill("Monday");
        await search.press("Enter");
        assert.match(
          await rv.locator(".rv-cue[data-focus=true]").innerText(),
          /04:18/,
        );
        await click("Library");
        assert.ok(await search.evaluate((el) => el === document.activeElement));
        await search.press("Escape");
        assert.ok(await search.evaluate((el) => el === document.activeElement));
        assert.equal(await search.inputValue(), "");
        await click("Pin Launch review");
        const row = rv
          .locator(".rv-record")
          .filter({ hasText: "Launch review" })
          .first();
        await click("Organize", row);
        await field("Folder name").fill("Press notes");
        await click("Save folder");
        await click("Press notes");
        await click("Organize", row);
        await click("Move to Trash");
        await click("Restore");
        await verifyLayout();
        await click("Pinned");
        assert.equal(await rv.locator(".rv-record").count(), 1);
        assert.match(await row.innerText(), /Press notes/);
        await row.locator(".rv-record-open").click();
        await click("Transcript");
        assert.match(await rv.locator(".rv-list").innerText(), /Asha/);
        assert.match(await rv.locator(".rv-list").innerText(), /Can we move/);
        await click("Private");
        assert.equal(
          await field("Your private notes").inputValue(),
          privateMarker,
        );
        await click("Library");
        await click("Privacy settings");
        const pref = page.locator('[data-pref="preview"]');
        const previous = await pref.getAttribute("aria-pressed");
        await pref.click();
        assert.equal(
          await pref.getAttribute("aria-pressed"),
          String(previous !== "true"),
        );
        await pref.click();
        assert.equal(await pref.getAttribute("aria-pressed"), previous);
        await page.locator('[data-pref="autoNotes"]').click();
        await nav("Library");
        await row.locator(".rv-record-open").click();
        assert.equal(
          await btn("Transcript").getAttribute("aria-pressed"),
          "true",
        );
        await click("Recap");
        await click("Create this recap");
        assert.equal(await rv.locator(".rv-claim").count(), 3);
        if (id === "C3") {
          await field("Reviewed open question").check();
          assert.ok(await field("Reviewed open question").isChecked());
        }
        await click("Library");
        await page.goto("about:blank");
        await page.goto(gallery + "/#/" + id + "/resume");
        await row.locator(".rv-record-open").click();
        await click("Private");
        assert.equal(
          await field("Your private notes").inputValue(),
          privateMarker,
        );
      },
    );
    await page.setViewportSize({ width: 550, height: 670 });
    for (const route of ["review", "library", "import"]) {
      await page.goto("about:blank");
      await visit(route);
      await verifyLayout();
    }
    assert.deepEqual(err, []);
    console.log(browserName, id, compact ? 820 : 1360, "R1–R4 pass");
  } catch (error) {
    errors.push(id);
    console.error(id, Object.keys(results), String(error).slice(0, 800), err);
    await page
      .screenshot({
        path: "/tmp/atelier-review-" + browserName + id + "-error.png",
        timeout: 1500,
      })
      .catch(() => {});
  } finally {
    await page.close();
  }
}
try {
  for (const size of [0, 1]) {
    for (let i = 0; i < ids.length; i += 3)
      await Promise.all(ids.slice(i, i + 3).map((id) => scenario(id, size)));
    assert.deepEqual(errors, []);
  }
  if (ids.join(" ") === all && browserName === "chromium")
    writeFileSync(
      new URL("review.json", import.meta.url),
      JSON.stringify(ev, null, 2) + "\n",
    );
} finally {
  await browser.close();
}
