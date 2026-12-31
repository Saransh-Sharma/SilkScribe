import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const server = process.env.GALLERY || "http://127.0.0.1:4389";
const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
const ids = (process.env.IDS || "A1 A2 A3 B1 B2 B3 C1 C2 C3").split(" ");
const answers = {},
  errors = [];
const evidence = {
  F1: "Checked Mac requirements, help and the privacy page at mobile width. Walked through the download, move and open screens on desktop.",
  F2: "Wrote before setup, delayed and failed the settings read. Recovered the same note on retry and reopened it without a grant.",
  M1: "Joined twice on the same occurrence. No capture until Record. Compared a prepared note with missing computer audio. Denied then allowed mic access on a fresh note.",
  M2: "Cancelled an initial write. Checked waiting, low input, digital silence and a disconnected microphone. Cleared warnings and kept the original note.",
  M3: "Paused in the call and checked the timer. Failed a resume in the note, repaired and resumed. The keyboard stayed on the toggle. Loss of computer audio stopped capture.",
  M4: "Saved for later, reopened offline and transcribed the same note. Repeated with a missing model and an interrupted session. Download resumed, retry succeeded and the transcript survived a failed recap.",
};
const worlds = [];
for (const id of ids)
  for (const width of process.env.WIDTH ? [+process.env.WIDTH] : [820, 1360])
    worlds.push({ width, id });
async function run({ width, id }) {
  const compact = width === 820,
    height = compact ? 640 : 920;
  const p = await browser.newPage({
    viewport: { width, height },
    reducedMotion: compact ? "reduce" : "no-preference",
  });
  p.setDefaultTimeout(5100);
  const faults = [];
  let current = "";
  p.on("pageerror", (e) => faults.push(e.message));
  const home = server + "/#/" + id + "/";
  const route = (r) => p.locator('.sim[data-route="' + r + '"]').waitFor();
  const start = async (s, r = s) => {
    await p.goto(home + s);
    await route(r);
    await p.evaluate(() => document.fonts.ready);
  };
  const get = (k) => p.locator('[data-meeting="' + k + '"]');
  const click = (k) => get(k).click();
  const btn = (t) => p.getByRole("button", { name: t, exact: true });
  const cond = async () => p.locator("[data-test=conditions]").click();
  const action = async (t) => {
    await cond();
    await p
      .locator(".test-controls")
      .getByRole("button", { name: t, exact: true })
      .click();
  };
  const input = async (v) => {
    await cond();
    await p.getByLabel("Audio condition").selectOption(v);
  };
  const state = async () =>
    p.evaluate(
      (id) => JSON.parse(localStorage.getItem("atelier.2.session." + id)),
      id,
    );
  const cap = async (t) => p.locator('[data-capture="' + t + '"]').waitFor();
  const mark = (k) => {
    answers[id] ??= {};
    answers[id][k] ??= [];
    answers[id][k].push(width);
  };
  const field = p.getByLabel("Private meeting note", { exact: true });
  const first = "Ask Sam for a revised plan. [private]";
  const view = async () =>
    assert.ok(
      await p
        .locator(".stage")
        .evaluate((el) => el.scrollWidth - el.clientWidth <= 1),
      "Overflow in " + current + " " + id + " at " + width,
    );
  const saved = async (t) =>
    p.locator(".n-saved").getByText(t).first().waitFor();
  const resume = async () => {
    await p.goto(server + "/index.html#/");
    await p.locator(".g-grid").waitFor();
    await start("resume", "note");
  };
  try {
    current = "F1";
    await start("site");
    if (compact) await btn("Toggle appearance").first().click();
    await p.setViewportSize({ width: 390, height: 830 });
    await view();
    assert.match(await p.locator(".mock-site").innerText(), /Apple silicon/);
    await btn("Privacy").click();
    await p.getByText("Local by default").waitFor();
    await btn("Help").click();
    await p.getByText("Check your Mac").waitFor();
    await btn("Overview").click();
    await p.setViewportSize({ width, height });
    const install = p.locator("[data-site=install]");
    for (let i = 0; i < 3; i++) await install.click();
    await route("welcome");
    assert.equal((await state()).mic, false);
    mark("F1");
    current = "F2";
    await action("Delay & fail settings read");
    await p
      .locator(".n-notice")
      .getByText(/Opening settings/)
      .waitFor();
    const notes = {
      B1: "Write a first entry",
      B3: "Start a private note",
      C1: "Meeting",
      C3: "Prepare for a call",
    };
    await p
      .locator(".welcome")
      .getByRole("button", { name: notes[id] || "Open a note", exact: true })
      .click();
    await field.fill(first);
    await p
      .locator(".n-notice")
      .getByText(/Settings unavailable/)
      .waitFor();
    await click("retry-settings");
    await view();
    await btn("Expand navigation").click();
    await btn("Collapse navigation").press("Escape");
    await btn("Expand navigation").waitFor();
    await resume();
    assert.equal(await field.inputValue(), first);
    assert.equal((await state()).mic, false);
    assert.equal((await state()).calendar, false);
    mark("F2");
    current = "M1";
    await click("setup");
    await click("deny");
    assert.equal(await get("record").isDisabled(), true);
    await click("mic");
    await click("both");
    assert.equal(await get("record").isDisabled(), true);
    await click("only");
    assert.equal(await get("record").isEnabled(), true);
    assert.equal(await field.inputValue(), first);
    await start("home");
    for (let i = 0; i < 2; i++) {
      await action("Show Teams reminder");
      await click("join");
      await route("note");
      if (!i) await field.fill(first);
      assert.equal(await field.inputValue(), first);
      assert.equal((await state()).capture, "idle");
    }
    await get("record").waitFor();
    await action("Remove computer audio");
    await click("setup");
    assert.equal(await get("record").isDisabled(), true);
    await click("only");
    assert.ok(await get("record").isEnabled());
    await click("both");
    await click("system");
    await click("record");
    await cap("starting");
    await btn("Cancel").click();
    await get("record").waitFor();
    assert.equal((await state()).audio, false);
    await p.locator(".n-heading").click();
    await click("record");
    await cap("starting");
    mark("M1");
    current = "M2";
    assert.match(await get("status").innerText(), /Waiting/);
    await cap("recording");
    await input("quiet");
    await p.getByText(/Quiet room ·/).waitFor();
    await input("silent");
    await get("status")
      .getByText(/No mic signal/)
      .waitFor();
    await input("device");
    await cap("error");
    await click("repair");
    await cap("paused");
    assert.equal(await field.inputValue(), first);
    await click("pause");
    await cap("recording");
    await view();
    mark("M2");
    current = "M3";
    await click("call");
    await route("call");
    await click("pause");
    await cap("paused");
    const before = await get("time").textContent();
    await p.waitForTimeout(1050);
    assert.equal(before, await get("time").textContent());
    await btn("Back to note").click();
    await cap("paused");
    assert.equal(before, await get("time").textContent());
    await input("write");
    await click("pause");
    await cap("starting");
    await cap("error");
    assert.equal(before, await get("time").textContent());
    await click("repair");
    await cap("paused");
    await get("pause").focus();
    await p.keyboard.press("Enter");
    await cap("recording");
    assert.equal(
      await get("pause").evaluate((b) => document.activeElement === b),
      true,
    );
    await p.keyboard.press("Space");
    await cap("paused");
    assert.equal(
      await get("pause").evaluate((b) => document.activeElement === b),
      true,
    );
    await click("pause");
    await cap("recording");
    await action("Remove computer audio");
    await cap("error");
    await p.getByText("Computer audio disconnected").waitFor();
    await click("repair");
    await cap("paused");
    mark("M3");
    current = "M4";
    await click("later");
    await saved("Saved for later");
    await action("Go offline");
    await resume();
    await saved("Saved for later");
    assert.equal((await state()).online, false);
    assert.equal(await field.inputValue(), first);
    await click("process");
    await get("review").waitFor();
    await click("review");
    await route("review");
    assert.equal((await state()).job, "ready");
    await start("recording", "note");
    await action("Remove meeting model");
    await click("stop");
    await saved("Transcription model needed");
    await click("download");
    await p.waitForFunction(
      () => document.querySelector(".n-model progress")?.value > 0,
    );
    await action("Go offline");
    await get("online").waitFor();
    await resume();
    await get("online").waitFor();
    const prior = (await state()).downloaded;
    assert.ok(prior > 0 && prior < 100);
    await click("online");
    await get("process").waitFor();
    await action("Fail next transcription");
    await click("process");
    await saved("Transcription stopped");
    await action("Fail next recap");
    await click("process");
    await saved(/Recap unavailable/);
    await click("review");
    await route("review");
    await p
      .locator(".rv")
      .getByText(/Retry recap/)
      .first()
      .waitFor();
    assert.equal((await state()).job, "ready");
    await start("recording", "note");
    await cap("recording");
    await field.fill(first);
    await resume();
    await saved("Interrupted session");
    assert.equal(await field.inputValue(), first);
    await view();
    assert.deepEqual(faults, []);
    mark("M4");
    console.log("pass", id, width);
  } catch (e) {
    errors.push([id, width, current]);
    console.error(
      id,
      width,
      current,
      e.message.slice(0, 500),
      faults,
      (
        await p
          .locator(".stage")
          .innerText({ timeout: 200 })
          .catch(() => p.url())
      ).slice(0, 360),
    );
  } finally {
    await p.close();
  }
}
const pool = Number(process.env.WORKERS || 4);
for (let i = 0; i < worlds.length; i += pool)
  await Promise.all(worlds.slice(i, i + pool).map(run));
await browser.close();
const complete = Object.values(answers).reduce(
  (acc, o) => acc + Object.keys(o).length,
  0,
);
console.log(
  complete,
  "of",
  ids.length * 6,
  engine.name(),
  "tasks. Failed variants",
  errors,
);
if (errors.length) process.exitCode = 1;
else if (!process.env.WIDTH && !process.env.IDS)
  writeFileSync(
    new URL(
      engine === webkit ? "meeting-webkit.json" : "meeting.json",
      import.meta.url,
    ),
    JSON.stringify(
      Object.fromEntries(
        ids.map((id) => [
          id,
          Object.fromEntries(
            Object.entries(evidence).map(([k, ev]) => [
              k,
              { status: "pass", evidence: ev, widths: answers[id][k].sort() },
            ]),
          ),
        ]),
      ),
      null,
      2,
    ) + "\n",
  );
