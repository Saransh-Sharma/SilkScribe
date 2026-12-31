import { mkdir, copyFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";

const publicDir = resolve("site/public");
await mkdir(publicDir, { recursive: true });
await copyFile(
  "src/ui/rare/LICENSE",
  resolve(publicDir, "rare-ui-license.txt"),
);
const icon = sharp(resolve("src/assets/silkscribe.svg"), { density: 320 });
for (const [name, size] of [
  ["favicon-16", 16],
  ["favicon-32", 32],
  ["apple-touch-icon", 180],
] as const) {
  await icon
    .clone()
    .resize(size, size)
    .png()
    .toFile(resolve(publicDir, name + ".png"));
}
await copyFile(
  "docs/product/examples/launch-review.vtt",
  resolve(publicDir, "launch-review.vtt"),
);
for (const file of ["a1-valley.webp", "a1-dusk.webp"]) {
  await copyFile(resolve("src/assets/field", file), resolve(publicDir, file));
}

// The compact preview grows to 74 CSS pixels on hover. Keep the original
// 1160:740 aspect ratio and enough resolution for Retina displays.
const peekDir = resolve(publicDir, "peek");
await mkdir(peekDir, { recursive: true });
for (const file of await readdir(publicDir)) {
  if (!/-(light|dark)\.png$/.test(file)) continue;
  await sharp(resolve(publicDir, file))
    .resize(174, 111)
    .webp({ quality: 82 })
    .toFile(resolve(peekDir, file.replace(/\.png$/, ".webp")));
}
