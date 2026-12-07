// Audit 2 — independent exploratory + regression suite for /next/.
// Own club, own ports (API 3991, web 4217), own report. Test DB only.
//   npx playwright test -c playwright.audit.config.js
import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";

const envFile = new URL("./e2e/.env.e2e", import.meta.url);
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2];
  }
}
if (!process.env.PGDATABASE || /badat_football/.test(process.env.PGDATABASE)) throw new Error("audit must run against a test database");
process.env.API_PORT = "3991";
process.env.E2E_WEB_PORT = "4217";
const BASE_URL = "http://127.0.0.1:4217/next/";

const phone = { ...devices["iPhone 13"], locale: "he-IL", timezoneId: "Asia/Jerusalem" };
export default defineConfig({
  testDir: "./e2e/audit2",
  outputDir: "./e2e/audit2-results",
  globalSetup: "./e2e/audit2/setup.js",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 8_000 },
  reporter: [["list"], ["html", { outputFolder: "e2e/audit2-html", open: "never" }], ["json", { outputFile: "e2e/audit2-report/results.json" }]],
  use: { baseURL: BASE_URL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium", use: { ...phone, browserName: "chromium" }, testIgnore: /x-browser/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 390, height: 844 }, locale: "he-IL" }, testMatch: /x-browser/ },
    { name: "webkit", use: { ...devices["iPhone 13"], browserName: "webkit", locale: "he-IL" }, testMatch: /x-browser/ },
    { name: "chromium-xb", use: { ...phone, browserName: "chromium" }, testMatch: /x-browser/ }
  ],
  webServer: [
    {
      command: "node server/index.js",
      url: "http://127.0.0.1:3991/api/health",
      env: { ...process.env, VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", API_PORT: "3991", WEB_ORIGIN: "http://127.0.0.1:4217", SUBSCRIPTION_DEADLINE_TICK_MS: "1000", QUEUE_PUSH_DELAY_MS: "4000" },
      reuseExistingServer: false, timeout: 30_000
    },
    {
      command: "npx vite --config client-next/vite.config.js --host 127.0.0.1 --port 4217 --strictPort",
      url: BASE_URL,
      env: { ...process.env, SQ_API_PROXY: "http://127.0.0.1:3991" },
      reuseExistingServer: false, timeout: 60_000
    }
  ]
});
