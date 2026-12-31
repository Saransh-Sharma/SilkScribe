// Browser-only examples with the fictional launch review.
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const server = process.env.GALLERY || "http://127.0.0.1:4389";
const dir = await mkdtemp(join(tmpdir(), "silkscribe-clips-"));
const out = fileURLToPath(new URL("../evidence/", import.meta.url));
const browser = await chromium.launch();
try {
  const viewport = { width: 1184, height: 788 };
  const p = await browser.newPage({
    viewport,
    recordVideo: { dir, size: viewport },
  });
  const video = p.video();
  const beat = (ms = 900) => p.waitForTimeout(ms);
  const tap = async (k) => {
    await p.locator('[data-meeting="' + k + '"]').click();
    await beat();
  };
  await p.goto(server + "/#/A1/prepared");
  await p.evaluate(() => document.fonts.ready);
  await beat(1200);
  await tap("record");
  await beat(1550);
  await tap("call");
  await beat(600);
  await tap("pause");
  await p.getByRole("button", { name: "Back to note" }).click();
  await beat(700);
  await tap("pause");
  await beat(1450);
  await tap("stop");
  await beat(1700);
  await tap("review");
  await beat(1700);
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
    "18",
    "-movflags",
    "+faststart",
    join(out, "meeting-demo.mp4"),
  ]);
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
