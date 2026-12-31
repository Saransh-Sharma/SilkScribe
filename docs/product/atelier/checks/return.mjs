import { chromium, webkit } from "playwright";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const gallery = process.env.GALLERY || "http://127.0.0.1:4389";
const ids = "A1 A2 A3 B1 B2 B3 C1 C2 C3".split(" ");
const outcomes = [];
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (let i = 0; i < 9; i += 3)
      await Promise.all(
        ids.slice(i, i + 3).map(async (id) => {
          const p = await browser.newPage({
            viewport:
              engine === webkit
                ? { width: 820, height: 640 }
                : { width: 1360, height: 920 },
            reducedMotion: "reduce",
          });
          p.setDefaultTimeout(4600);
          const meeting = (k) => p.locator('[data-meeting="' + k + '"]');
          const menu = async (name) => {
            await p.locator("[data-test=conditions]").click();
            await p
              .locator(".test-controls")
              .getByText(name, { exact: true })
              .click();
          };
          const nav = (name) =>
            p
              .locator(".proto-nav")
              .getByRole("button", { name, exact: true })
              .click();
          const touch = (key) => p.locator("[data-pref=" + key + "]").click();
          const captions = () => p.locator(".pref-group p").innerText();
          const cap = (key) =>
            p.locator('[data-capture="' + key + '"]').waitFor();
          const fired = [];
          p.on("pageerror", (e) => fired.push(e.message));
          try {
            await p.goto(gallery + "/#/" + id + "/prepared");
            await meeting("record").waitFor();
            await menu("Reset voice training");
            await nav("Voice typing");
            await p.locator('.v-onboard[data-step="1"]').waitFor();
            await nav("Meeting");
            await meeting("record").waitFor();
            assert.equal(await p.locator(".n-help").count(), 0);
            await p.getByText("How it works", { exact: true }).click();
            await p.getByLabel("Dismiss tip").click();
            await menu("Show first meeting tips");
            await meeting("setup").click();
            await p.getByLabel(/Add screen context/).check();
            await meeting("record").click();
            await cap("recording");
            await p.getByText(/Teams window/).waitFor();
            await meeting("pause").click();
            await cap("paused");
            await p.getByText(/Screen off/).waitFor();
            await meeting("pause").click();
            await cap("recording");
            await menu("Switch shared window");
            await p
              .getByText("Window changed. Screen capture stopped.")
              .waitFor();
            await cap("recording");
            await meeting("later").click();
            await p
              .getByText("Saved for later", { exact: true })
              .last()
              .waitFor();
            await nav("Settings");
            assert.match(await captions(), /Local/);
            await touch("external");
            assert.match(await captions(), /External tools/);
            await touch("remote");
            assert.match(await captions(), /External tools.*provider/);
            await touch("external");
            assert.doesNotMatch(await captions(), /External tools/);
            await touch("remote");
            assert.match(await captions(), /Local/);
            const model = p
              .locator(".pref-line")
              .filter({ hasText: "Meeting transcription" });
            await model.getByText("Remove", { exact: true }).click();
            await meeting("download").click();
            await model.getByText("Remove", { exact: true }).waitFor();
            await nav("Meeting");
            await meeting("process").waitFor();
            assert.deepEqual(fired, []);
            outcomes.push({ engine: engine.name(), id, status: "pass" });
            console.log("pass", id, engine.name());
          } catch (e) {
            console.error(
              id,
              engine.name(),
              e.message.slice(0, 310),
              await p
                .locator(".stage")
                .innerText({ timeout: 500 })
                .catch(() => p.url()),
            );
            process.exitCode = 1;
          } finally {
            await p.close();
          }
        }),
      );
  } finally {
    await browser.close();
  }
}
if (outcomes.length === 18)
  writeFileSync(
    new URL("return.json", import.meta.url),
    JSON.stringify(
      {
        procedure:
          "Returning meeting user, first voice setup, recalled tips, pause and loss of screen context, four privacy combinations, restore model from Settings. Simulated inputs only.",
        outcomes,
      },
      null,
      2,
    ) + "\n",
  );
