// U07 · Batch 7 measurement (before/after): automated accessibility (axe,
// WCAG 2.1 A/AA) on every main screen and sheet, as a player and as the full
// admin, night and day theme at 390 px; touch targets (< 24 px = WCAG 2.2 AA
// minimum, < 44 px = comfortable); unnamed controls; keyboard focus ring;
// running animations with "reduce motion" on.
// Run before and after (UX_LABEL=before|after); writes
// e2e/audit2-report/ux7/<label>/ (screenshots + metrics.json). Measurement
// only — the regression assertions live in r07b-a11y.spec.js.
import { test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import { W, apiAs, adminApi, bundle, patchMatch, login } from "./h.js";
import { q, one, made, cleanup, round, oneTimers, register } from "./rh.js";

const LABEL = process.env.UX_LABEL || "after";
const OUT = new URL(`../audit2-report/ux7/${LABEL}/`, import.meta.url);
let sub = null;
test.afterAll(async () => {
  if (made.length) {
    await q("DELETE FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = ANY($1::uuid[]))", [made]);
    await q("UPDATE matches SET status = 'teams_published' WHERE id = ANY($1::uuid[]) AND status IN ('finished', 'stats_published')", [made]);
  }
  await cleanup();
  if (sub) { await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [sub]); await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub]); }
});

function save(key, value) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = new URL("metrics.json", OUT);
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  all[key] = value;
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
}
async function ctxFor(browser, theme, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/", ...extra });
  await ctx.addInitScript((t) => localStorage.setItem("sq:theme", t), theme);
  return ctx;
}
// Everything measured on the screen as it is now.
async function measure(page, name) {
  await page.waitForTimeout(1300); // entrance animations finished (axe would sample mid-fade)
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const violations = axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes.slice(0, 4).map((n) => `${n.target.join(" ")}${n.any?.[0]?.data?.contrastRatio ? ` (${n.any[0].data.contrastRatio}:1 ${n.any[0].data.fgColor} on ${n.any[0].data.bgColor})` : ""}`) }));
  const targets = await page.evaluate(() => {
    const top = document.querySelector(".sheet:last-of-type") || document;
    const els = [...(document.querySelector("section.sheet") ? document.querySelectorAll("section.sheet button, section.sheet a[href], section.sheet [role=switch], section.sheet input, section.sheet select")
      : document.querySelectorAll("body button, body a[href], body [role=switch], body input, body select"))];
    const small = []; const tiny = []; const unnamed = [];
    for (const el of els) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height || getComputedStyle(el).visibility === "hidden") continue;
      if (el.closest("[inert]")) continue;
      const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || (el.labels?.[0]?.textContent) || "").trim().replace(/\s+/g, " ").slice(0, 24);
      if (!name && el.tagName !== "INPUT") unnamed.push(el.className || el.tagName);
      // The touch area includes an invisible hit box (::after, A1-09) when there is one.
      const after = getComputedStyle(el, "::after");
      const hit = after.content !== "none" && after.position === "absolute" ? after.getPropertyValue("height") : "";
      const w = Math.round(b.width), h = Math.round(Math.max(b.height, parseFloat(hit) || 0));
      if (w < 24 || h < 24) tiny.push(`${name || el.tagName} ${w}×${h}`);
      else if (w < 44 || h < 44) small.push(`${name || el.tagName} ${w}×${h}`);
    }
    void top;
    return { checked: els.length, under44: small.length, under24: tiny.length, small: small.slice(0, 12), tiny: tiny.slice(0, 12), unnamed: unnamed.slice(0, 8) };
  });
  const scrollX = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: new URL(`${name}.png`, OUT).pathname });
  const summary = { axe: violations.reduce((n, v) => n + v.nodes, 0), rules: violations.map((v) => `${v.id}×${v.nodes}`), violations, targets, scrollX };
  save(name, summary);
  return summary;
}
const tab = (page, label) => page.locator("nav.dock button", { hasText: label }).click();
const area = (page, label) => page.locator(".seg button", { hasText: label }).first().click();
async function closeSheet(page) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); }

test("accessibility scan: player and admin screens, night and day", async ({ browser }) => {
  test.setTimeout(600_000);
  const a = await adminApi();
  // A played round (results editor), with long Hebrew names on the teams.
  const m = await round("U07 נגישות", "2029-09-02", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  for (const p of ps) await register(m, p);
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  const b = await bundle(m.id);
  const pitch = b.pitches.find((p) => p.teams.every((t) => t.players.length));
  const [A, B] = pitch.teams;
  const g = (await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null, clientKey: `u07-${Date.now()}` })).game;
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals`, { scorerId: A.players[0].id, expectLatest: true, clientKey: `u07-g-${Date.now()}` });
  // A published subscription month with two signups (paid switches, month grid).
  const s = await a("POST", "/api/admin/subscriptions", { year: 2030, month: 9, pricePerMatch: 40 }).catch(() => null);
  if (s?.id || s?.subscription?.id) {
    sub = s.id || s.subscription.id;
    await a("POST", `/api/admin/subscriptions/${sub}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() }).catch(() => {});
    for (const p of W().members.slice(0, 2)) await (await apiAs(p.phone))("POST", `/api/subscriptions/${sub}/signup`).catch(() => {});
  }
  const player = ps[0];
  const results = {};
  for (const theme of ["night", "day"]) {
    // Player
    let ctx = await ctxFor(browser, theme);
    let page = await ctx.newPage();
    await login(page, player.phone);
    results[`${theme}/player-home`] = await measure(page, `${theme}-player-home`);
    await tab(page, "הרכב"); results[`${theme}/player-squad`] = await measure(page, `${theme}-player-squad`);
    await tab(page, "לייב"); results[`${theme}/player-live`] = await measure(page, `${theme}-player-live`);
    await tab(page, "טבלה"); results[`${theme}/player-table`] = await measure(page, `${theme}-player-table`);
    await page.getByRole("button", { name: "הפרופיל שלי" }).click(); results[`${theme}/player-profile`] = await measure(page, `${theme}-player-profile`); await closeSheet(page);
    await page.getByRole("button", { name: "התראות" }).click(); results[`${theme}/player-inbox`] = await measure(page, `${theme}-player-inbox`); await closeSheet(page);
    await ctx.close();
    // Admin
    ctx = await ctxFor(browser, theme);
    page = await ctx.newPage();
    await login(page, W().admin.phone);
    await tab(page, "ניהול"); await area(page, "המחזור");
    const [, mm, dd] = "2029-09-02".split("-").map(Number);
    await page.locator(".fixture-strip .kpi", { hasText: `${dd}.${mm}` }).first().click().catch(() => {});
    results[`${theme}/admin-round`] = await measure(page, `${theme}-admin-round`);
    const queue = page.locator("button.li", { hasText: "נרשמים ותור" });
    if (await queue.count()) { await queue.first().click(); results[`${theme}/admin-queue`] = await measure(page, `${theme}-admin-queue`); await closeSheet(page); }
    await tab(page, "לייב"); results[`${theme}/admin-live`] = await measure(page, `${theme}-admin-live`);
    await tab(page, "ניהול");
    await area(page, "שחקנים"); results[`${theme}/admin-players`] = await measure(page, `${theme}-admin-players`);
    await page.locator(".list .li.tap").first().click(); results[`${theme}/admin-player-card`] = await measure(page, `${theme}-admin-player-card`); await closeSheet(page);
    await area(page, "מועדון");
    for (const [id, label] of [["sub", "מנוי"], ["push", "התראות"], ["settings", "הגדרות"], ["log", "לוג"]]) {
      await page.locator(".seg button", { hasText: label }).last().click();
      results[`${theme}/admin-club-${id}`] = await measure(page, `${theme}-admin-club-${id}`);
    }
    await ctx.close();
  }
  save("_summary", Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { axe: v.axe, rules: v.rules.join(" "), under44: v.targets.under44, under24: v.targets.under24, unnamed: v.targets.unnamed.length, scrollX: v.scrollX }])));
});

test("reduce motion: infinite animations still running; keyboard focus ring", async ({ browser }) => {
  for (const theme of ["night", "day"]) {
    const ctx = await ctxFor(browser, theme, { reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await login(page, W().admin.phone);
    await page.waitForTimeout(1500);
    const anims = await page.evaluate(() => document.getAnimations().filter((x) => x.playState === "running" && x.effect?.getComputedTiming?.().iterations === Infinity).map((x) => `${x.animationName || "anim"} @ ${x.effect.target?.className?.baseVal ?? x.effect.target?.className ?? ""}`));
    // Keyboard focus: tab to the first control and compare with unfocused.
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const el = document.activeElement; if (!el || el === document.body) return "nothing focused";
      const s = getComputedStyle(el);
      return `${el.tagName.toLowerCase()} outline ${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}; shadow ${s.boxShadow.slice(0, 40)}`;
    });
    save(`${theme}/reduce-motion`, { runningInfinite: anims.length, which: anims.slice(0, 8) });
    save(`${theme}/focus-ring`, ring);
    await ctx.close();
  }
});
