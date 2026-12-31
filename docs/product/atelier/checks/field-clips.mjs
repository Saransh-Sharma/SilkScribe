// Silent browser walkthroughs. All people, words and inputs are scripted.
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const root = process.env.GALLERY || "http://127.0.0.1:4389";
const where = fileURLToPath(new URL("../evidence/", import.meta.url));
const temp = await mkdtemp(join(tmpdir(), "field-notes-"));
const browser = await chromium.launch();
const viewport = { width: 1232, height: 830 };
async function shoot(name, steps) {
  const p = await browser.newPage({
    viewport,
    recordVideo: { dir: temp, size: viewport },
  });
  p.setDefaultTimeout(6500);
  const video = p.video();
  const wait = (n) => p.waitForTimeout(n);
  const button = (name) => p.getByRole("button", { name, exact: true });
  const tap = async (target, ms = 700) => {
    let el = typeof target === "string" ? button(target) : target;
    await el.hover();
    await wait(230);
    await el.click();
    await p.mouse.move(15, 60);
    await wait(ms);
  };
  const hold = async () => {
    await p.locator('[data-voice="key"]').hover();
    await p.mouse.down();
    await wait(1100);
    await p.mouse.up();
    await p
      .locator(".v-status")
      .filter({ hasText: /Inserted|edit this line/ })
      .waitFor();
    await p.mouse.move(30, 70);
    await wait(1700);
  };
  await p.goto(root + "/#/A1/welcome");
  await p.evaluate(() => document.fonts.ready);
  await wait(1350);
  await steps({ p, tap, hold, wait });
  await p.close();
  execFileSync("ffmpeg", [
    "-nostdin",
    "-loglevel",
    "error",
    "-y",
    "-i",
    await video.path(),
    "-pix_fmt",
    "yuv420p",
    "-an",
    "-vcodec",
    "libx264",
    "-threads",
    "2",
    "-crf",
    "17",
    "-movflags",
    "+faststart",
    join(where, name + ".mp4"),
  ]);
  console.log(name, "saved");
}
try {
  await Promise.all([
    shoot("a1-walkthrough", async ({ p, tap, wait }) => {
      const line = p.getByLabel("First line of a private note");
      await line.focus();
      await wait(400);
      await line.pressSequentially("Ask Mira about the print run.", {
        delay: 55,
      });
      await wait(650);
      await line.press("Enter");
      await wait(1500);
      await tap("Set up recording", 1100);
      await tap("Mic + computer");
      await tap("Allow microphone");
      await tap("Allow computer audio");
      await tap("Record", 2600);
      await tap("Pause", 1200);
      await tap("Save for later", 2000);
      await tap(p.locator(".proto-nav [aria-label=Home]"), 1150);
      await tap("Toggle appearance", 1850);
    }),
    shoot("voice-demo", async ({ tap, hold }) => {
      for (const text of [
        "Try voice typing",
        "Allow microphone",
        "Allow Accessibility",
        "Download model",
        "Try my shortcut",
      ])
        await tap(text, 950);
      await hold();
      await tap("Try in Mail", 1250);
      await hold();
    }),
  ]);
} finally {
  await browser.close();
  await rm(temp, { recursive: true, force: true });
}
