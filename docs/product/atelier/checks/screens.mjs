import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
const base = process.env.GALLERY || "http://127.0.0.1:4389";
const browser = await chromium.launch();
const dir = fileURLToPath(new URL("../evidence/", import.meta.url));
try {
  const p = await browser.newPage({
    viewport: { width: 1420, height: 960 },
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  });
  for (const [route, output] of [
    ["", "gallery"],
    ["#/compare/A1/B3/welcome", "first-launch"],
    ["#/compare/Original/A1/saved", "save-comparison"],
    ["#/compare/C1/A2/dictate", "dictation-comparison"],
    ["#/compare/B2/C2/review", "review-comparison"],
    ["#/compare/Original/B3/welcome", "onboarding-comparison"],
  ]) {
    await p.goto(base + "/" + route);
    await p.locator(route ? ".g-duo" : ".g-main").waitFor();
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((e) => {
          e.loading = "eager";
          return e.decode();
        }),
      );
    });
    await p.waitForTimeout(450);
    await p.screenshot({
      path: dir + output + ".jpg",
      quality: 92,
      fullPage: true,
      animations: "disabled",
      caret: "hide",
    });
  }
} finally {
  await browser.close();
}
