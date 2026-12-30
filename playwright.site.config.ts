import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./site/tests",
  workers: 1,
  outputDir: ".build/site-test-results",
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:4299",
    contextOptions: { reducedMotion: "reduce" },
  },
  webServer: {
    command:
      "node node_modules/vite/bin/vite.js preview --config vite.site.config.ts --host 127.0.0.1 --port 4299 --strictPort",
    url: "http://127.0.0.1:4299",
    reuseExistingServer: false,
  },
});
