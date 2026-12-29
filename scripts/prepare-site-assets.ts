import { mkdir, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";

const publicDir = resolve("site/public");
await mkdir(publicDir, { recursive: true });
await copyFile(
  "src/ui/rare/LICENSE",
  resolve(publicDir, "rare-ui-license.txt"),
);
const icon = sharp(resolve("Menu Bar Icon.png"));
for (const [name, size] of [
  ["favicon-32", 32],
  ["apple-touch-icon", 180],
] as const) {
  await icon
    .clone()
    .resize(size, size)
    .png()
    .toFile(resolve(publicDir, name + ".png"));
}
// The share card comes from the same fictional walkthrough as the README.
await sharp(resolve("docs/product/meeting-preview.png"))
  .resize(1200, 630, { fit: "cover", position: "top" })
  .webp({ quality: 90 })
  .toFile(resolve(publicDir, "og-image.webp"));

await copyFile(
  "docs/product/examples/launch-review.vtt",
  resolve(publicDir, "launch-review.vtt"),
);
