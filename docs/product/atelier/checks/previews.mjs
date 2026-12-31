/**
 * After building, serve the atelier directory on localhost:4389 and run
 * node checks/previews.mjs [stage ...]. The welcome covers are separate.
 * Set IDS="A1 B1" to check specific concepts, or GALLERY for a different port.
 */
import { chromium } from "@playwright/test";
import { transform } from "esbuild";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const source = await readFile(
  new URL("../src/model.ts", import.meta.url),
  "utf8",
);
const { code } = await transform(source, { loader: "ts", format: "esm" });
const { ids, stages } = await import(
  "data:text/javascript," + encodeURIComponent(code)
);
const base = process.env.GALLERY || "http://127.0.0.1:4389";
const out = new URL("../previews/", import.meta.url);
const all = Object.keys(stages).filter((stage) => stage !== "welcome");
const chosen = process.argv.length > 2 ? process.argv.slice(2) : all;
const concepts = process.env.IDS?.trim().split(/\s+/) ?? ids;
if (
  chosen.some((step) => !all.includes(step)) ||
  concepts.some((id) => !ids.includes(id))
)
  throw new Error("Unexpected stage or direction");
const pending = chosen.flatMap((step) => concepts.map((id) => ({ id, step })));
const results = [],
  errors = [],
  scroll = [];
const width = 1000,
  height = 665;
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
async function worker() {
  const page = await browser.newPage({
    viewport: { width, height: height + 50 },
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  });
  const errorsOnPage = [];
  page.on("pageerror", (e) => errorsOnPage.push(e.message));
  page.setDefaultTimeout(5000);
  while (pending.length) {
    const { id, step } = pending.shift();
    const name = id + "-" + step;
    try {
      errorsOnPage.length = 0;
      await page.goto("about:blank");
      await page.goto(base + "/#/" + id + "/" + step);
      const bar = await page.locator(".g-bar").boundingBox();
      await page.setViewportSize({
        width,
        height: height + Math.ceil(bar.height),
      });
      const sim = page.locator('.sim[data-id="' + id + '"]');
      await sim.waitFor();
      const layout = await sim.evaluate(async (canvas) => {
        const stage = canvas.querySelector(".stage");
        const images = new Set();
        for (const node of [canvas, ...canvas.querySelectorAll("*")]) {
          const bg = getComputedStyle(node).backgroundImage;
          for (const match of bg.matchAll(/url\(["']?([^)"']+)/g))
            images.add(match[1]);
        }
        await Promise.all([
          document.fonts.ready,
          ...Array.from(canvas.querySelectorAll("img"), (i) => i.decode()),
          ...Array.from(images, (src) => {
            const i = new Image();
            i.src = src;
            return i.decode();
          }),
        ]);
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        return {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
          dx: Math.max(
            stage.scrollWidth - stage.clientWidth,
            canvas.scrollWidth - canvas.clientWidth,
          ),
          dy: stage.scrollHeight - stage.clientHeight,
          text: stage.innerText.trim().length,
        };
      });
      if (
        layout.width !== width ||
        layout.height !== height ||
        layout.dx > 1 ||
        layout.text < 20
      )
        throw new Error(
          "Unexpected crop, overflow or blank pane " + JSON.stringify(layout),
        );
      if (layout.dy > 2) scroll.push([name, layout.dy]);
      const input = await sim.screenshot({
        animations: "disabled",
        caret: "hide",
      });
      const output = await sharp(input)
        .webp({ quality: 87 })
        .toBuffer({ resolveWithObject: true });
      const pixels = await sharp(output.data)
        .resize(100)
        .greyscale()
        .raw()
        .toBuffer();
      if (
        output.info.width !== width ||
        output.info.height !== height ||
        Math.max(...pixels) - Math.min(...pixels) < 32
      )
        throw new Error("Blank or incorrectly sized image");
      if (errorsOnPage.length) throw new Error(errorsOnPage.join("\n"));
      await writeFile(new URL(name + ".webp", out), output.data);
      results.push(name);
    } catch (e) {
      errors.push(name);
      console.error(name, e.message.slice(0, 480));
    }
  }
  await page.close();
}
try {
  await Promise.all(
    Array.from({ length: Number(process.env.WORKERS || 4) }, () => worker()),
  );
} finally {
  await browser.close();
}
console.log(
  "Saved",
  results.length,
  "previews at",
  width + " × " + height + ".",
  errors.length,
  "errors.",
);
if (scroll.length)
  console.log(
    "Scrollable panes (additional pixels)",
    scroll.map(([id, dy]) => id + " +" + dy).join(", "),
  );
if (errors.length) process.exitCode = 1;
