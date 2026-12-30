import { mkdir, copyFile } from "node:fs/promises";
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
