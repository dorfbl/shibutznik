// Shared helpers for the SQUADIO e2e specs.
import fs from "node:fs";
import { expect } from "@playwright/test";

export const world = () => JSON.parse(fs.readFileSync(new URL("./.auth/world.json", import.meta.url), "utf8"));

// UX findings collected across specs → e2e/report/ux-findings.json (read by the report builder).
const FINDINGS = new URL("./report/ux-findings.json", import.meta.url);
export function finding(area, severity, title, detail = "", shot = null) {
  fs.mkdirSync(new URL("./report/", import.meta.url), { recursive: true });
  const all = fs.existsSync(FINDINGS) ? JSON.parse(fs.readFileSync(FINDINGS, "utf8")) : [];
  if (!all.some((f) => f.area === area && f.title === title)) all.push({ area, severity, title, detail, shot });
  fs.writeFileSync(FINDINGS, JSON.stringify(all, null, 2));
}

export async function shot(page, name) {
  fs.mkdirSync(new URL("./report/shots/", import.meta.url), { recursive: true });
  const path = new URL(`./report/shots/${name}.png`, import.meta.url).pathname;
  await page.screenshot({ path, fullPage: false });
  return `shots/${name}.png`;
}

// Console errors / page crashes, attached per test.
export function watchConsole(page) {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(pravatar|fonts)/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
  return errors;
}

export async function login(page, phone, pw = world().pw) {
  await page.goto("./");
  await page.locator("input[inputmode=tel]").fill(phone);
  await page.locator("input[type=password]").fill(pw);
  await page.locator("button.big-cta").click();
  await expect(page.locator("nav.dock")).toBeVisible({ timeout: 15_000 });
}

export async function logout(page) {
  await page.evaluate(() => { Object.keys(localStorage).filter((k) => k.startsWith("sq:")).forEach((k) => localStorage.removeItem(k)); sessionStorage.clear(); });
}

export async function tab(page, label) {
  await page.locator("nav.dock button", { hasText: label }).click();
  await page.waitForTimeout(450);
}

export const sheet = (page) => page.locator(".sheet").last();

export async function closeSheet(page) {
  await sheet(page).getByRole("button", { name: "סגירה" }).click();
  await page.waitForTimeout(400);
}

// Drag the ball across a SwipeCommit track like a finger would (RTL → leftwards).
/** Resolves once the element has stopped moving (same box on consecutive
 * animation frames) — sheets slide in with a spring, and a drag measured
 * mid-animation misses the knob. A condition, not a fixed delay. */
export async function settled(loc, frames = 4) {
  await loc.evaluate((el, n) => new Promise((resolve) => {
    let last = null; let same = 0; const t0 = performance.now();
    const tick = () => {
      const r = el.getBoundingClientRect(); const key = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
      same = key === last ? same + 1 : 0; last = key;
      if (same >= n || performance.now() - t0 > 3000) resolve(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), frames);
}

export async function swipe(page, scope, label) {
  const track = label ? scope.locator(".swipe", { has: page.getByRole("button", { name: label }) }) : scope.locator(".swipe").first();
  await expect(track).toBeVisible();
  await track.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const knob = track.locator(".knob");
  await settled(knob);
  const t = await track.boundingBox();
  const k = await knob.boundingBox();
  const y = k.y + k.height / 2;
  await page.mouse.move(k.x + k.width / 2, y);
  await page.mouse.down();
  const endX = t.x + 20;
  for (let i = 1; i <= 12; i++) await page.mouse.move(k.x + k.width / 2 + ((endX - (k.x + k.width / 2)) * i) / 12, y);
  await page.mouse.up();
  await page.waitForTimeout(600);
}

export async function confirmSwipe(page) {
  const s = sheet(page);
  await expect(s.locator(".swipe")).toBeVisible();
  await swipe(page, s);
}

export async function toast(page, text) {
  await expect(page.locator(".toasts")).toContainText(text, { timeout: 10_000 });
}

// ─── UX probes ───
export async function overflowAt(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll(".app *, .sheet *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).position === "fixed") continue;
      if (el.closest(".hscroll, .stadium, .fill, .swipe")) continue;
      if (r.right > vw + 1 || r.left < -1) out.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(" ")[0]} "${(el.textContent || "").trim().slice(0, 24)}"`);
    }
    return { vw, scrollW: document.documentElement.scrollWidth, out: [...new Set(out)].slice(0, 8) };
  });
}

export async function smallTargets(page, min = 40) {
  return page.evaluate((min) => {
    const out = [];
    for (const el of document.querySelectorAll("button, a[href], [role=switch], input, select")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || el.closest("[aria-hidden=true]")) continue;
      if (r.width < min || r.height < min) out.push(`${el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 18) || el.tagName} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return [...new Set(out)];
  }, min);
}

export async function unlabeledButtons(page) {
  return page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => {
    const r = b.getBoundingClientRect();
    return r.width && !(b.textContent || "").trim() && !b.getAttribute("aria-label") && !b.getAttribute("title");
  }).map((b) => b.className.split(" ")[0] || "button"));
}

// ─── Direct API (bulk set-up only; the flows under test go through the UI) ───
const API = `http://127.0.0.1:${process.env.API_PORT || 3990}`;
const tokens = new Map();
// The registration switches live behind the registration chip in the round
// header (Batch 5 follow-up, approved 2026-12-07): open them if needed.
export async function registrationSwitches(page) {
  const sw = page.getByRole("switch").filter({ hasText: "הרשמה למנויים" });
  if (!(await sw.isVisible().catch(() => false))) {
    await page.locator("#registration-chip").click();
    await sw.waitFor();
  }
  return page.locator(".sheet", { has: sw });
}

export async function apiAs(phone) {
  if (!tokens.has(phone)) {
    const w = world();
    const r = await fetch(`${API}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, password: w.pw, orgSlug: w.slug }) });
    const j = await r.json();
    if (!r.ok) throw new Error(`login ${phone}: ${JSON.stringify(j)}`);
    tokens.set(phone, j.token);
  }
  const token = tokens.get(phone);
  return async (method, path, body) => {
    const r = await fetch(API + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j)}`);
    return j;
  };
}
export async function adminApi() { return apiAs(world().admin.phone); }
export async function activeMatch() {
  const a = await adminApi();
  const admin = await a("GET", "/api/admin");
  return admin.activeMatch;
}
