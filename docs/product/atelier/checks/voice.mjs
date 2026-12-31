/** Run from the project root with node docs/product/atelier/checks/voice.mjs.
 * The browser drives the local simulation only. No device permission is requested.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";
const browserName = process.env.BROWSER || "chromium";
const engine = browserName === "webkit" ? webkit : chromium;
const browser = await engine.launch();
const base = process.env.GALLERY || "http://127.0.0.1:4389";
const IDs = (process.env.IDS || "A1 A2 A3 B1 B2 B3 C1 C2 C3").split(" ");
const results = [];
const errors = [];
const phrase = "We’re moving the launch to Monday.";
const msg = "Hi Mira,\n\nThanks,\nAlex";
const first = "Hi Mira,\n" + phrase + "\nThanks,\nAlex";
const findings = {
  F4: "Recovered access, paused and resumed the model download, changed a busy shortcut and dictated in practice. Only a practice take counted. Draft retained through Mail and the lesson.",
  V1: "Inserted once between greeting and signature with a saved hold key and hands-free F8. Undo restored the draft. Hidden preview kept insertion status visible.",
  V2: "Withdrew a queued take, held another to the listening state, then queued a hands-free take. Cancelled without additional text.",
  V3: "Simulated failed delivery, revoked access and changed focus. Recovered each sentence at the cursor after explicit retry.",
  V4: "Excluded the simulated meeting mic, cancelled, then dictated again. Both the floating control and draft show the return to recording.",
};
async function run(id, order) {
  const small = process.env.WIDTH
    ? Number(process.env.WIDTH) === 820
    : order % 2 === 0;
  const page = await browser.newPage({
    viewport: small
      ? { width: 820, height: 640 }
      : { width: 1360, height: 920 },
    reducedMotion: small ? "reduce" : "no-preference",
  });
  page.setDefaultTimeout(6500);
  const err = [];
  page.on("pageerror", (e) => err.push(e.message));
  const get = (key) => page.locator('[data-voice="' + key + '"]').first();
  const key = get("key"),
    field = get("field"),
    fault = get("fault"),
    next = get("next");
  const phase = (s) => page.locator(".v-status").getByText(s).first().waitFor();
  const action = (s) =>
    page
      .locator(".v-stage")
      .getByRole("button", { name: s, exact: true })
      .first()
      .click();
  const nav = (s) =>
    page
      .locator(".proto-nav")
      .getByRole("button", { name: s, exact: true })
      .click();
  const checkLayout = async () =>
    assert.equal(
      await page
        .locator(".v-stage")
        .first()
        .evaluate((el) => el.clientWidth >= el.scrollWidth - 1),
      true,
      "voice layout overflows horizontally",
    );
  const has = async (text) => {
    try {
      await page.waitForFunction(
        (expected) =>
          document.querySelector('[data-voice="field"]')?.value === expected,
        text,
      );
    } catch (e) {
      throw new Error(
        "Expected " +
          JSON.stringify(text) +
          " but got " +
          JSON.stringify(
            await field.inputValue({ timeout: 300 }).catch(() => null),
          ),
      );
    }
  };
  const start = async (step) => {
    await page.goto("about:blank");
    await page.goto(base + "/#/" + id + "/" + step);
  };
  const mark = (task) => results.push([id, task]);
  try {
    await start("setup");
    await next.waitFor();
    await checkLayout();
    await action("Deny");
    await action("Restore access");
    await action("Allow Accessibility");
    await action("Download model");
    await page.waitForTimeout(310);
    await action("Pause download");
    const paused = await page
      .locator(".v-stage progress")
      .getAttribute("value");
    assert(+paused > 0 && +paused < 100);
    await action("Resume download");
    await action("Try a conflict");
    await action("Use ⌃ M instead");
    await action("Try my shortcut");
    await field.fill("Typed by hand. ");
    assert.equal(await get("mail").count(), 0);
    await action("Try in Mail");
    await key.click();
    await has(first);
    assert.equal(await page.locator(".v-preview").textContent(), phrase);
    await get("undo").click();
    await has(msg);
    await nav("Sample");
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await nav("Voice typing");
    await has("Typed by hand. ");
    assert.equal(await get("mail").count(), 0);
    await field.press("Control+m");
    await has("Typed by hand. " + phrase);
    await get("mail").click();
    await has(msg);
    await nav("Voice typing");
    await has("Typed by hand. " + phrase);
    await nav("Settings");
    await page.locator('[data-pref="preview"]').click();
    await nav("Dictate");
    await has(msg);
    await checkLayout();
    mark("F4");
    await key.click();
    await has(first);
    await phase(/Inserted/);
    assert.equal(await page.locator(".v-preview").count(), 0);
    await get("undo").click();
    await has(msg);
    await get("tools").click();
    await page.locator(".v-binding select").selectOption("F8");
    await page.locator(".v-binding input").check();
    await get("tools").click();
    await field.press("F8");
    await phase(/Hands-free/);
    await field.press("F8");
    await has("Hi Mira,\nCan you check the estimate?\nThanks,\nAlex");
    mark("V1");
    await get("undo").click();
    await get("tools").click();
    await page.locator(".v-binding input").uncheck();
    await get("tools").click();
    await fault.selectOption("slow");
    await key.click();
    await phase(/Transcribing/);
    await key.click();
    await page.waitForTimeout(250);
    assert.equal(await field.inputValue(), msg);
    await has(
      "Hi Mira,\nI’ll send the revised plan by Thursday.\nThanks,\nAlex",
    );
    await page.waitForTimeout(250);
    await phase(/Inserted|withdrawn/);
    await get("undo").click();
    await has(msg);
    // Hold the second key through delivery and cancel without touching the first.
    await field.focus();
    await field.press("F8");
    await phase(/Transcribing/);
    await page.keyboard.down("F8");
    await phase(/queued/i);
    await phase(/Listening/);
    await page.keyboard.press("Escape");
    await page.keyboard.up("F8");
    await phase(/cancelled/);
    await has(first);
    await get("undo").click();
    await get("tools").click();
    await page.locator(".v-binding input").check();
    await get("tools").click();
    await fault.selectOption("slow");
    await key.click();
    await phase(/Hands-free/);
    await key.click();
    await phase(/Transcribing/);
    await key.click();
    await phase(/queued/i);
    await phase(/Hands-free/);
    await get("cancel").click();
    await phase(/cancelled/);
    await has("Hi Mira,\nCan you check the estimate?\nThanks,\nAlex");
    await get("tools").click();
    await page.locator(".v-binding input").uncheck();
    await get("tools").click();
    mark("V2");
    await get("undo").click();
    await fault.selectOption("failure");
    await key.click();
    await get("retry").waitFor();
    assert.equal(await field.inputValue(), msg);
    await get("retry").click();
    await has(
      "Hi Mira,\nI’ll send the revised plan by Thursday.\nThanks,\nAlex",
    );
    await get("undo").click();
    await fault.selectOption("revoke");
    await key.click();
    await next.click();
    await get("retry").click();
    await has(first);
    await get("undo").click();
    await key.click();
    await page.locator(".v-foot button").first().focus();
    await get("retry").waitFor();
    assert.equal(await field.inputValue(), msg);
    await get("retry").click();
    await has("Hi Mira,\nCan you check the estimate?\nThanks,\nAlex");
    mark("V3");
    await start("recording");
    const meetingNote = page.getByLabel("Private meeting note", {
      exact: true,
    });
    const originalNote = await meetingNote.inputValue();
    await page.locator('[data-meeting="dictate"]').first().click();
    await field.waitFor();
    await get("tools").click();
    await page.locator(".v-binding input").check();
    await get("tools").click();
    const before = await field.inputValue();
    await key.click();
    await page
      .locator(".v-meeting")
      .getByText(/Meeting mic excluded/)
      .waitFor();
    assert.match(
      await page.locator(".tracking").textContent(),
      /Meeting mic excluded/,
    );
    await get("cancel").click();
    await page
      .locator(".v-meeting")
      .getByText(/Meeting mic active/)
      .waitFor();
    assert.match(await page.locator(".tracking").textContent(), /Recording/);
    assert.equal(await field.inputValue(), before);
    await key.click();
    await key.click();
    await phase(/Inserted/);
    const after = await field.inputValue();
    assert.equal(after.length > before.length, true);
    await page
      .locator(".v-meeting")
      .getByText(/Meeting mic active/)
      .waitFor();
    await checkLayout();
    await page.locator(".tracking").click();
    await page.locator('.n-capture[data-capture="recording"]').waitFor();
    assert.equal(await meetingNote.inputValue(), originalNote);
    assert.match(
      await page.locator('[data-meeting="pause"]').textContent(),
      /Pause/,
    );
    assert.deepEqual(err, []);
    mark("V4");
    console.log(id, "F4 V1 V2 V3 V4 passed", browserName);
  } catch (e) {
    console.error(
      id,
      results.filter(([cid]) => cid === id),
      await page
        .locator(".v-stage")
        .first()
        .textContent({ timeout: 500 })
        .catch(() => page.url()),
      e.message.slice(0, 780),
      err,
    );
    errors.push(id);
  } finally {
    await page.close();
  }
}
const workers = Number(process.env.WORKERS || 2);
try {
  for (let index = 0; index < IDs.length; index += workers) {
    await Promise.all(
      IDs.slice(index, index + workers).map((id, j) => run(id, index + j)),
    );
  }
} finally {
  await browser.close();
}
console.log(
  results.length,
  "of",
  IDs.length * 5,
  "voice tasks passed in",
  browserName,
);
if (errors.length) process.exitCode = 1;
else if (!process.env.IDS && browserName === "chromium") {
  const checks = {};
  for (const [id, task] of results) {
    checks[id] ??= {};
    checks[id][task] = { status: "pass", evidence: findings[task] };
  }
  writeFileSync(
    new URL("voice.json", import.meta.url),
    JSON.stringify(
      Object.fromEntries(IDs.map((id) => [id, checks[id]])),
      null,
      2,
    ) + "\n",
  );
}
