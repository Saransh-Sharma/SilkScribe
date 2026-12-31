// One continuous session per design. No state injection, audio or external actions.
// Run after building and serving the gallery. Set GALLERY to change the local URL.
import { chromium, webkit } from "playwright";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const base =
  (process.env.GALLERY || "http://127.0.0.1:4389").replace(/\/$/, "") + "/";
const result = {
  procedure:
    "Fresh browser context per direction. Start at Welcome. Use visible controls through first setup, Mail, a Teams reminder, a new recording, a second dictation, processing, close and reopen the tab, find a source and save a draft. No simulated-state injection. Fictional data only.",
  measurement:
    "Counts represent this scripted path only. Each on-screen voice gesture counts as one click or key press. Text replacements count once per field. A model download in parallel with a recording counts as one delay. Interrupted waits and harness tab operations are separate. No human time, preference or hardware result is inferred.",
  limits: [
    "This route follows the same scripted actions in each prototype. Matching counts cannot establish which design makes the path easier to discover.",
    "The capture timer runs for seconds. Source times such as 09:05 refer to the longer fictional Launch review. This exercise verifies navigation and text preservation only.",
    "Simulate conditions, Show Teams reminder and changing the scripted speech are test controls. They account for three of the pointer actions. One of the two filled fields changes the simulated speech.",
  ],
  runs: [],
};
const ids = (process.env.IDS || "A1 B3 C1 A2 B1 C3 A3 B2 C2").split(" ");
const first = "We’re moving the launch to Monday.";
const second = "Can you check the estimate?";
const note = "Private reminder about the red envelope.";
const run = async (browser, id, compact) => {
  const context = await browser.newContext({
    viewport: compact
      ? { width: 820, height: 640 }
      : { width: 1360, height: 920 },
    reducedMotion: compact ? "reduce" : "no-preference",
  });
  let p;
  const stats = {
    direction: id,
    engine: browser.browserType().name(),
    view: compact ? "820 × 640, reduced motion" : "1360 × 920, normal motion",
    stages: [],
    issues: [],
    status: "running",
  };
  result.runs.push(stats);
  const page = async () => {
    p = await context.newPage();
    p.setDefaultTimeout(5400);
    p.on("pageerror", (e) =>
      stats.issues.push("Page error · " + e.message.slice(0, 160)),
    );
  };
  let stage;
  const begin = (name) => {
    stage = {
      name,
      clicks: 0,
      keys: 0,
      textEntries: 0,
      scriptedWaits: [],
      events: [],
    };
    stats.stages.push(stage);
  };
  const evidence = (msg) => stage.events.push(msg);
  const wait = (msg) => stage.scriptedWaits.push(msg);
  const button = (name, root = p) =>
    root.getByRole("button", { name, exact: typeof name === "string" });
  const voice = (name) => p.locator('[data-voice="' + name + '"]').first();
  const meeting = (name) => p.locator('[data-meeting="' + name + '"]').first();
  const tap = async (el, label) => {
    if (typeof el === "string") {
      label = el;
      el = button(el);
    }
    await el.click();
    stage.clicks++;
    evidence(label);
  };
  const text = async (el, words, label) => {
    await el.fill(words);
    stage.textEntries++;
    evidence(label);
  };
  const on = async (route) =>
    p.locator('.sim[data-route="' + route + '"]').waitFor();
  const check = async (el, pattern) => {
    await el.filter({ hasText: pattern }).first().waitFor();
  };
  const inserted = async () => check(p.locator(".v-status"), /Inserted/);
  const noteField = () => p.getByLabel("Private meeting note", { exact: true });
  const capture = async (state) =>
    p.locator('.n-capture[data-capture="' + state + '"]').waitFor();
  try {
    await page();
    await p.goto(base + "#/" + id + "/welcome");
    begin("First practice result");
    await tap(
      button(
        { B1: /Dictate a thought/, C1: /^Voice/, C3: /Say a sentence/ }[id] ||
          /^Try voice typing/,
        p.locator(".welcome"),
      ),
      "Start voice typing",
    );
    await on("setup");
    for (const label of [
      "Allow microphone",
      "Allow Accessibility",
      "Download model",
    ])
      await tap(label);
    wait("Voice model download");
    await tap("Try my shortcut");
    await tap(voice("key"), "Press on-screen fn");
    wait("Practice insertion");
    await voice("mail").waitFor();
    assert.equal(await voice("field").inputValue(), first);
    evidence("One sentence in practice");
    begin("Mail result");
    await tap(voice("mail"), "Try in Mail");
    await on("dictate");
    await tap(voice("key"), "Press on-screen fn");
    wait("Mail insertion");
    await inserted();
    const message = await voice("field").inputValue();
    assert.equal(message, "Hi Mira,\n" + first + "\nThanks,\nAlex");
    evidence("One insertion between greeting and signature");
    begin("Set up a call");
    await tap("Simulate conditions");
    await tap("Show Teams reminder");
    await tap(meeting("join"), "Join and open note");
    await on("note");
    assert.ok(await meeting("setup").isVisible());
    assert.equal(await p.locator(".n-capture").count(), 0);
    evidence("The reminder opened an idle note with first-meeting guidance");
    await text(noteField(), note, "Write private reminder");
    await tap(meeting("setup"), "Set up recording");
    await tap(meeting("both"), "Mic + computer");
    await tap(meeting("system"), "Allow computer audio");
    await tap(meeting("download"), "Get meeting model");
    await p.getByLabel("Meeting model", { exact: true }).waitFor();
    wait("Meeting model download in background");
    await tap(meeting("record"), "Record");
    await capture("starting");
    await check(meeting("status"), /Waiting/);
    wait("First successful simulated audio write");
    await capture("recording");
    await check(meeting("status"), /Recording/);
    evidence("Recording follows waiting");
    begin("Interrupt resume and recover");
    await tap(meeting("call"), "Switch to Teams");
    await tap(meeting("pause"), "Pause in floating controls");
    await capture("paused");
    const paused = await meeting("time").innerText();
    await tap("Back to note");
    await tap(meeting("pause"), "Resume");
    await capture("starting");
    await tap("Cancel");
    await capture("paused");
    assert.equal(await meeting("time").innerText(), paused);
    evidence("Cancelled a pending write. Timer held while paused.");
    await tap(meeting("pause"), "Retry resume");
    wait("Successful resume write");
    await capture("recording");
    assert.equal(await noteField().inputValue(), note);
    begin("Dictate while recording");
    await tap(meeting("dictate"), "Dictate in Mail");
    await on("dictate");
    assert.equal(await voice("field").inputValue(), message);
    await tap(p.locator(".v-text"), "Change scripted speech");
    await text(
      p.getByLabel("Custom test phrase"),
      second,
      "Set a distinct test phrase",
    );
    const tracking = p.locator(".tracking");
    await voice("key").hover();
    await p.mouse.down();
    stage.clicks++;
    await check(tracking, /Meeting mic excluded/);
    await check(p.locator(".v-meeting"), /Meeting mic excluded/);
    evidence("Hold on-screen fn. Meeting mic excluded in both places.");
    await p.mouse.up();
    wait("Second Mail insertion");
    await inserted();
    await check(p.locator(".v-meeting"), /Meeting mic active/);
    await check(tracking, /Recording/);
    const delivered = await voice("field").inputValue();
    assert.equal(delivered, message.replace(first, first + " " + second));
    evidence(
      "Greeting, first sentence and signature preserved. Mic active again.",
    );
    await tap(tracking, "Return to meeting");
    await capture("recording");
    assert.equal(await noteField().inputValue(), note);
    begin("Stop and process");
    await tap(meeting("stop"), "Stop");
    await capture("saving");
    wait("Save audio");
    await check(p.locator(".n-saved"), /Audio saved/);
    wait("Final transcription");
    await meeting("review").waitFor();
    evidence("Audio saved, transcript ready. Private text retained.");
    assert.equal(await noteField().inputValue(), note);
    begin("Return and find a source");
    await p.close();
    await page();
    await p.goto(base);
    evidence(
      "Closed the tab and reopened the gallery in the same browser context",
    );
    await tap(
      p
        .locator(".g-tile")
        .filter({ has: button("Compare " + id) })
        .locator(".g-resume"),
      "Resume saved session",
    );
    await on("note");
    assert.equal(await noteField().inputValue(), note);
    await tap(meeting("review"), "Open review");
    await on("review");
    const rv = p.locator(".rv");
    const action = async (name) => tap(button(name, rv), name);
    await action("Ask");
    await action("Who will send the plan?");
    await check(rv.locator(".rv-reply"), /Sam .*Thursday/);
    await tap(button(/09:05/, rv.locator(".rv-reply")), "Open 09:05 source");
    await check(rv.locator(".rv-cue[data-focus=true]"), /Thursday/);
    evidence("Sam’s source confirms Thursday");
    begin("Draft an unsent follow-up");
    await action("Private");
    assert.equal(await rv.getByLabel("Your private notes").inputValue(), note);
    await action("Export");
    const draft = rv.getByLabel("Follow-up draft", { exact: true });
    const copy = await draft.inputValue();
    assert.match(copy, /Monday.*budget is pending.*Sam.*Thursday/);
    assert.ok(!copy.includes(note));
    await action("Keep draft");
    await button("Saved", rv).waitFor();
    evidence(
      "Reviewed and kept an unsent draft with all three facts and no private reminder",
    );
    stats.status = stats.issues.length ? "partial" : "pass";
  } catch (e) {
    stats.status = "failed";
    stats.issues.push(stage?.name + " · " + e.message.slice(0, 340));
    process.exitCode = 1;
    console.error(
      stats.direction,
      stats.engine,
      stats.issues,
      await p
        .locator(".stage")
        .innerText({ timeout: 300 })
        .catch(() => p.url()),
    );
  } finally {
    stats.totals = { clicks: 0, keys: 0, textEntries: 0, scriptedWaits: 0 };
    for (const row of stats.stages) {
      for (const name of ["clicks", "keys", "textEntries"])
        stats.totals[name] += row[name];
      stats.totals.scriptedWaits += row.scriptedWaits.length;
    }
    console.log(id, stats.engine, stats.status, stats.totals);
    await context.close();
  }
};
await Promise.all(
  [chromium, webkit].map(async (engine) => {
    if (process.env.BROWSER && process.env.BROWSER !== engine.name()) return;
    const browser = await engine.launch();
    for (let n = 0; n < ids.length; n += 3)
      await Promise.all(
        ids.slice(n, n + 3).map((id) => run(browser, id, engine === webkit)),
      );
    await browser.close();
  }),
);
result.runs.sort(
  (a, b) =>
    a.direction.localeCompare(b.direction) || a.engine.localeCompare(b.engine),
);
if (!process.env.BROWSER && !process.env.IDS)
  writeFileSync(
    new URL("workday.json", import.meta.url),
    JSON.stringify(result, null, 2) + "\n",
  );
