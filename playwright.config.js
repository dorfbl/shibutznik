// Playwright e2e for the SQUADIO "Matchday" client (/next/).
//
// Runs a private API on the TEST database plus the client dev server, seeds a
// fresh club per run (e2e/global-setup.js) and drives it on phone viewports.
// Credentials come from e2e/.env.e2e (gitignored). Never the production DB.
import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";

const envFile = new URL("./e2e/.env.e2e", import.meta.url);
const env = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
}
Object.assign(process.env, env);
if (!process.env.PGDATABASE || /badat_football/.test(process.env.PGDATABASE)) {
  throw new Error("e2e must run against a test database (set PGDATABASE in e2e/.env.e2e)");
}

const API_PORT = process.env.API_PORT || "3990";
const WEB_PORT = process.env.E2E_WEB_PORT || "4216";
export const BASE_URL = `http://127.0.0.1:${WEB_PORT}/next/`;

export default defineConfig({
  testDir: "./e2e/tests",
  outputDir: "./e2e/test-results",
  globalSetup: "./e2e/global-setup.js",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: [["list"], ["html", { outputFolder: "e2e/html-report", open: "never" }], ["json", { outputFile: "e2e/report/results.json" }]],
  use: {
    baseURL: BASE_URL,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}
  },
  projects: [
    { name: "iphone", use: { ...devices["iPhone 13"], browserName: "chromium" } }
  ],
  webServer: [
    {
      command: "node server/index.js",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { ...process.env, VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", API_PORT, WEB_ORIGIN: `http://127.0.0.1:${WEB_PORT}` },
      reuseExistingServer: false,
      timeout: 30_000
    },
    {
      command: `npx vite --config client-next/vite.config.js --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: BASE_URL,
      env: { ...process.env, SQ_API_PROXY: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000
    }
  ]
});
