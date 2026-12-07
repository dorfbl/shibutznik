// Audit-2 helpers: world, login, API, structured findings, workflow metrics, state checks.
import fs from "node:fs";
import { expect } from "@playwright/test";
export { sheet, toast, tab, overflowAt, smallTargets, unlabeledButtons, watchConsole, settled, registrationSwitches } from "../helpers.js";
import { settled } from "../helpers.js";

export const W = () => JSON.parse(fs.readFileSync(new URL("../.auth/world2.json", import.meta.url), "utf8"));
const OUT = (f) => new URL(`../audit2-report/${f}`, import.meta.url);
function append(file, rec, key) {
  fs.mkdirSync(OUT(""), { recursive: true });
  const all = fs.existsSync(OUT(file)) ? JSON.parse(fs.readFileSync(OUT(file), "utf8")) : [];
  const i = key ? all.findIndex((x) => x[key] === rec[key]) : -1;
  if (i >= 0) all[i] = rec; else all.push(rec);
  fs.writeFileSync(OUT(file), JSON.stringify(all, null, 2));
}

export async function shot(page, name, full = false) {
  fs.mkdirSync(OUT("shots/"), { recursive: true });
  await page.screenshot({ path: OUT(`shots/${name}.png`).pathname, fullPage: full });
  return `shots/${name}.png`;
}

/** A new finding: { id, area, severity, title, steps[], expected, actual, impact, fix, shot, persona } */
export function finding(f) {
  append("findings.json", f, "id");
  // Regression: an observed problem fails this test until it's fixed.
  expect.soft(`${f.id} ${f.title}`, "open finding").toBe("(none)");
}
/** Business-state verification row. */
export function state(check, expected, actual, ok = JSON.stringify(expected) === JSON.stringify(actual)) {
  append("state.json", { check, expected: String(expected), actual: String(actual), ok }, "check");
  expect.soft(ok, `${check}: expected ${expected}, got ${actual}`).toBe(true);
  return ok;
}
/** Coverage row for scenarios that can't be automated or aren't supported. */
export function coverage(area, scenario, status, note = "") { append("coverage.json", { area, scenario, status, note }, "scenario"); }

export async function login(page, phone, { pw = W().pw } = {}) {
  await page.goto("./");
  // Signed in from an earlier step on this page? Sign out first (as a user switching accounts would).
  if (await page.locator("nav.dock").isVisible().catch(() => false) || await page.evaluate(() => Boolean(localStorage.getItem("sq:session")))) {
    await page.evaluate(() => { Object.keys(localStorage).filter((k) => k.startsWith("sq:") && k !== "sq:theme").forEach((k) => localStorage.removeItem(k)); sessionStorage.clear(); });
    await page.reload();
  }
  await page.locator("input[inputmode=tel]").fill(phone);
  await page.locator("input[type=password]").fill(pw);
  await page.locator("button.big-cta").click();
  await expect(page.locator("nav.dock")).toBeVisible({ timeout: 15_000 });
}

const API = "http://127.0.0.1:3991";
const tokens = new Map();
export async function apiAs(phone) {
  if (!tokens.has(phone)) {
    const r = await fetch(`${API}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, password: W().pw, orgSlug: W().slug }) });
    const j = await r.json(); if (!r.ok) throw new Error(`login ${phone}: ${JSON.stringify(j)}`);
    tokens.set(phone, j.token);
  }
  return async (method, path, body, { raw = false } = {}) => {
    const r = await fetch(API + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${tokens.get(phone)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (raw) return { status: r.status, body: j };
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j)}`);
    return j;
  };
}
export const adminApi = () => apiAs(W().admin.phone);
export async function adminState() { return (await adminApi())("GET", "/api/admin"); }
export async function bundle(matchId) {
  const a = await adminApi();
  return matchId ? a("PATCH", `/api/admin/matches/${matchId}`, {}) : (await a("GET", "/api/admin")).activeMatch;
}
/** Change round fields the way the apps do: with "expect" = the values seen just before. */
export async function patchMatch(matchId, fields, who = W().admin) {
  const a = await apiAs(who.phone);
  const m = (await a("PATCH", `/api/admin/matches/${matchId}`, {})).match;
  const expect = Object.fromEntries(Object.keys(fields).map((k) => [k, k === "match_date" ? m.match_date : String(m[k] ?? "")]));
  return a("PATCH", `/api/admin/matches/${matchId}`, { ...fields, expect });
}
export async function playerInfo(id) { return (await adminState()).players.find((p) => p.id === id); }
export async function regOf(matchId, playerId) { return (await bundle(matchId)).registrations.find((r) => r.player_id === playerId); }

/** Fast fixture set-up through the API (the creation UI itself is covered by the baseline suite). */
export async function apiFixture({ title, date, teams = 2, size = 3, price = 30, open = true } = {}) {
  const a = await adminApi();
  const m = (await a("POST", "/api/admin/matches", { title, matchDate: date, startsAt: "20:00", location: "מגרש התיכון", teamsPerPitch: teams, playersPerTeam: size, oneTimePrice: price })).match;
  if (open) await patchMatch(m.id, { members_can_register: true, one_timers_can_register: true, roster_published: true });
  return m;
}
export async function apiRegister(matchId, player, attending = true) { return (await apiAs(player.phone))("POST", `/api/matches/${matchId}/register`, { attending }); }

// ─── Workflow metrics ───
export function flow(page, name, persona) {
  const m = { name, persona, taps: 0, typed: 0, swipes: 0, scrolls: 0, sheets: 0, confirms: 0, waitsForFeedback: [], t0: Date.now() };
  const dockTop = async () => page.evaluate(() => document.querySelector("nav.dock")?.getBoundingClientRect().top ?? innerHeight);
  async function reach(loc) {
    const box = await loc.boundingBox();
    const limit = await dockTop();
    if (box && (box.y + box.height > limit || box.y < 0)) m.scrolls++;
    await loc.scrollIntoViewIfNeeded();
  }
  return {
    async tap(loc, { sheet = false, confirm = false } = {}) { await reach(loc); await loc.click(); m.taps++; if (sheet) m.sheets++; if (confirm) m.confirms++; },
    async type(loc, text) { await reach(loc); await loc.fill(text); m.typed++; },
    async swipe(scope, label) {
      const track = label ? scope.locator(".swipe", { has: page.getByRole("button", { name: label }) }) : scope.locator(".swipe").first();
      await reach(track); await dragSwipe(page, track); m.swipes++;
    },
    note(k, v) { m[k] = v; },
    done(extra = {}) { m.ms = Date.now() - m.t0; delete m.t0; append("metrics.json", { ...m, ...extra }, "name"); return m; }
  };
}

export async function dragSwipe(page, track) {
  await expect(track).toBeVisible();
  await track.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await settled(track.locator(".knob"));
  const t = await track.boundingBox(); const k = await track.locator(".knob").boundingBox();
  const y = k.y + k.height / 2; const x0 = k.x + k.width / 2; const x1 = t.x + 20;
  await page.mouse.move(x0, y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 12, y);
  await page.mouse.up(); await page.waitForTimeout(600);
}
export async function swipe(page, scope, label) {
  const track = label ? scope.locator(".swipe", { has: page.getByRole("button", { name: label }) }) : scope.locator(".swipe").first();
  await dragSwipe(page, track);
}
export async function adminHome(page, who = W().admin) {
  await login(page, who.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
}
export const ticket = (page) => page.locator("#home-fixture");
