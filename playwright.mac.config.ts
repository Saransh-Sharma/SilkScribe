import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// Run beside Tauri dev or an existing checkout without sharing its Vite process.
const url = "http://localhost:1439";
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: url },
  webServer: {
    command: "node node_modules/vite/bin/vite.js --port 1439 --strictPort",
    url,
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
