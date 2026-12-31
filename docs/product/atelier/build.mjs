import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["src/main.tsx"],
  bundle: true,
  minify: true,
  format: "iife",
  jsx: "automatic",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
  external: ["art/*"],
  outfile: "atelier.js",
  target: ["chrome111", "safari17"],
  legalComments: "inline",
});
for (const id of ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3"])
  writeFileSync(
    id + ".html",
    '<!doctype html><meta charset="utf-8"><title>SilkScribe ' +
      id +
      '</title><meta http-equiv="refresh" content="0;url=index.html#/' +
      id +
      '"><a href="index.html#/' +
      id +
      '">Open ' +
      id +
      "</a>",
  );
