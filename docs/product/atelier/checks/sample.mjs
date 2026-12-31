// Run from the SilkScribe root after building the local gallery.
import { chromium, webkit } from "playwright";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const base = process.env.GALLERY || "http://127.0.0.1:4389";
const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
const ids = "A1 A2 A3 B1 B2 B3 C1 C2 C3".split(" ");
const results = {};
const run = async (id, width) => {
  const compact = width === 820;
  const p = await browser.newPage({
    viewport: { width, height: compact ? 640 : 920 },
    reducedMotion: compact ? "reduce" : "no-preference",
  });
  p.setDefaultTimeout(3400);
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  const lesson = p.locator(".sm-lesson");
  const button = (name) => lesson.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const checkSize = async () => {
    const [overflow, down] = await p
      .locator(".stage")
      .evaluate((e) => [
        e.scrollWidth - e.clientWidth,
        e.scrollHeight - e.clientHeight,
      ]);
    assert.ok(overflow <= 1, "horizontal overflow " + overflow);
    assert.ok(down <= 1, "vertical overflow " + down);
  };
  try {
    await p.goto(base + "/#/" + id + "/sample");
    await lesson.waitFor();
    await p.evaluate(() => document.fonts.ready);
    if (compact) {
      await p
        .getByRole("button", { name: "Toggle appearance" })
        .first()
        .click();
      await click("Play");
    }
    await click("Pause");
    const turn = lesson.locator(".sm-caption blockquote[aria-hidden=false]");
    const y = (await button("Play").boundingBox()).y;
    await checkSize();
    for (const [name, expected] of [
      ["Dev at 06:42", "hasn’t been approved"],
      ["Sam at 09:05", "Thursday"],
    ]) {
      await click("Jump to " + name);
      assert.ok((await turn.innerText()).includes(expected));
      assert.ok(
        Math.abs((await button("Play").boundingBox()).y - y) < 1,
        "player moved",
      );
    }
    await click("Rewind");
    assert.match(await turn.innerText(), /Monday/);
    await click("Play");
    await button("Skip to questions").press("Enter");
    const questions = lesson.locator(".sm-list button");
    assert.equal(await questions.count(), 4);
    await checkSize();
    let revealed = [];
    for (let n = 0; n < 4; n++) {
      await questions.nth(n).press("Enter");
      for (const source of await lesson.locator(".sm-cites button").all()) {
        await source.press("Enter");
        const match = await lesson.locator("mark").innerText();
        revealed.push(match);
        await checkSize();
      }
      await click("Ask another");
      assert.ok(
        await questions.nth(n).evaluate((e) => e === document.activeElement),
      );
    }
    assert.deepEqual(
      revealed,
      Array(2)
        .fill(["Friday to Monday", "hasn’t been approved yet", "by Thursday"])
        .flat(),
    );
    await click("Replay");
    await click("Pause");
    await click("Finish");
    await p.locator('.sim[data-route="home"] .home-' + id).waitFor();
    const state = await p.evaluate(
      (id) => JSON.parse(localStorage.getItem("atelier.2.session." + id)),
      id,
    );
    assert.equal(state.capture, "idle");
    assert.equal(state.audio, false);
    assert.equal(state.note, "");
    assert.equal(state.job, "none");
    assert.deepEqual(errors, []);
    console.log(id, width, "passed");
  } finally {
    await p.close();
  }
};
for (const row of ["A", "B", "C"])
  await Promise.all(
    ids
      .filter((x) => x.startsWith(row))
      .map(async (id) => {
        try {
          await run(id, 820);
          await run(id, 1360);
          results[id] = {
            F3: {
              status: "pass",
              evidence:
                engine.name() +
                " · 820 × 640 dark with reduced motion and 1360 × 920 light. Paused, sought Dev and Sam, rewound, interrupted playback, explored four questions and six sources by keyboard, restored focus and replayed. Finish returned Home with empty note, no capture or job.",
            },
          };
        } catch (e) {
          results[id] = {
            F3: { status: "failed", evidence: e.message.slice(0, 300) },
          };
          console.error(id, e.message.slice(0, 300));
          process.exitCode = 1;
        }
      }),
  );
await browser.close();
if (engine === chromium)
  writeFileSync(
    new URL("sample.json", import.meta.url),
    JSON.stringify(
      Object.fromEntries(ids.map((id) => [id, results[id]])),
      null,
      2,
    ) + "\n",
  );
