// Batch 7 performance measurement (A1-10): cold start of a production build
// for a signed-in player and admin, on a throttled phone connection.
//   node e2e/perf/measure-load.mjs <label> <web-base-url> <out.json>
// Needs a running API behind the web server (test database only) and the
// audit world (e2e/.auth/world2.json). Each run: fresh context, cache off,
// "slow 4G" (1.6 Mbps down, 750 kbps up, 150 ms RTT) and 4× CPU slowdown.
import fs from "node:fs";
import { chromium, devices } from "@playwright/test";

const [label, base, out] = process.argv.slice(2);
const W = JSON.parse(fs.readFileSync(new URL("../.auth/world2.json", import.meta.url), "utf8"));
const RUNS = Number(process.env.RUNS || 5);

async function signedIn(browser, phone) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], baseURL: base, locale: "he-IL" });
  const page = await ctx.newPage();
  await page.goto("./");
  await page.locator("input[inputmode=tel]").fill(phone);
  await page.locator("input[type=password]").fill(W.pw);
  await page.locator("button.big-cta").click();
  await page.locator("nav.dock").waitFor({ timeout: 20_000 });
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}
async function coldStart(browser, state, openAdmin) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], baseURL: base, locale: "he-IL", storageState: state });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  let js = 0, requests = 0;
  const sizes = new Map();
  cdp.on("Network.responseReceived", (e) => sizes.set(e.requestId, e.response.url));
  cdp.on("Network.loadingFinished", (e) => { requests++; if (/\.js(\?|$)/.test(sizes.get(e.requestId) || "")) js += e.encodedDataLength; });
  const t0 = Date.now();
  await page.goto("./");
  await page.locator("nav.dock").waitFor({ timeout: 60_000 });
  const interactive = Date.now() - t0;
  // Admin: until the admin screen itself is on screen (staff land there).
  let admin = null;
  if (openAdmin) {
    if (!(await page.locator(".screen .seg").first().isVisible().catch(() => false))) await page.locator("nav.dock button", { hasText: "ניהול" }).click();
    await page.locator(".screen .seg").first().waitFor({ timeout: 60_000 });
    admin = Date.now() - t0;
  }
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
  await ctx.close();
  return { interactive, admin, js, requests, ...nav };
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

const browser = await chromium.launch();
const result = { label, base, runs: RUNS, conditions: "slow 4G 1.6 Mbps / 150 ms RTT, CPU ×4, cache off" };
for (const [who, phone, openAdmin] of [["player", W.ones[0].phone, false], ["admin", W.admin.phone, true]]) {
  const state = await signedIn(browser, phone);
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await coldStart(browser, state, openAdmin));
  result[who] = {
    jsKB: Math.round(median(runs.map((r) => r.js)) / 1024),
    requests: median(runs.map((r) => r.requests)),
    dclMs: median(runs.map((r) => r.dcl)),
    appReadyMs: median(runs.map((r) => r.interactive)),
    ...(openAdmin ? { adminScreenMs: median(runs.map((r) => r.admin)) } : {})
  };
}
await browser.close();
const all = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
all[label] = result;
fs.writeFileSync(out, JSON.stringify(all, null, 2));
console.log(JSON.stringify(result));
