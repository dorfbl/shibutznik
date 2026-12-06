// 10 · UX audit across every main screen: widths, tap targets, labels, console errors, axe a11y (night + day)
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import { world, login, tab, watchConsole, overflowAt, smallTargets, unlabeledButtons, finding } from "../helpers.js";

const W = () => world();
const OUT = new URL("../report/audit.json", import.meta.url);
const audit = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { screens: [] };
const save = () => fs.writeFileSync(OUT, JSON.stringify(audit, null, 2));

const PLAYER_SCREENS = [["בית", "home"], ["הרכב", "squad"], ["לייב", "live"], ["טבלה", "stats"]];
const ADMIN_AREAS = [["המחזור", "admin-round"], ["שחקנים", "admin-players"], ["מועדון", "admin-club"]];

async function probe(page, id, width, theme) {
  await page.waitForTimeout(900);
  const over = await overflowAt(page);
  const small = await smallTargets(page, 40);
  const unl = await unlabeledButtons(page);
  const axe = await new AxeBuilder({ page }).include(".app").withTags(["wcag2a", "wcag2aa"]).analyze();
  const violations = axe.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, count: v.nodes.length, sample: v.nodes[0]?.target?.join(" ") }));
  const path = `shots/audit-${id}-${width}-${theme}.png`;
  await page.screenshot({ path: new URL(`../report/${path}`, import.meta.url).pathname, fullPage: true });
  audit.screens = audit.screens.filter((s) => !(s.id === id && s.width === width && s.theme === theme));
  audit.screens.push({ id, width, theme, overflow: over.out, scrollW: over.scrollW, vw: over.vw, smallTargets: small, unlabeled: unl, axe: violations, shot: path });
  save();
  return { over, small, unl, violations };
}

for (const width of [320, 375, 390, 430]) {
  test(`player screens @${width}px (night)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 820 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", baseURL: `http://127.0.0.1:${process.env.E2E_WEB_PORT || 4216}/next/` });
    const page = await ctx.newPage();
    const errors = watchConsole(page);
    const b = await (await import("../helpers.js")).activeMatch();
    const me = W().players.find((p) => p.id === b.pitches[0].teams[0].players[0].id);
    await login(page, me.phone);
    for (const [label, id] of PLAYER_SCREENS) {
      await tab(page, label);
      const r = await probe(page, id, width, "night");
      expect.soft(r.over.scrollW, `${id} horizontal scroll at ${width}px`).toBeLessThanOrEqual(width);
    }
    if (errors.length) finding("Stability", "medium", `Console errors on player screens (${width}px)`, errors.slice(0, 3).join(" | "));
    await ctx.close();
  });
}

for (const width of [320, 390]) {
  test(`admin screens @${width}px (night)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 820 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", baseURL: `http://127.0.0.1:${process.env.E2E_WEB_PORT || 4216}/next/` });
    const page = await ctx.newPage();
    const errors = watchConsole(page);
    await login(page, W().admin.phone);
    await tab(page, "ניהול");
    for (const [label, id] of ADMIN_AREAS) {
      await page.locator(".seg button", { hasText: label }).first().click();
      const r = await probe(page, id, width, "night");
      expect.soft(r.over.scrollW, `${id} horizontal scroll at ${width}px`).toBeLessThanOrEqual(width);
    }
    for (const [label, id] of [["מנוי", "club-sub"], ["התראות", "club-push"], ["הגדרות", "club-settings"], ["לוג", "club-log"]]) {
      await page.locator(".seg button", { hasText: label }).click();
      await probe(page, id, width, "night");
    }
    if (errors.length) finding("Stability", "medium", `Console errors on admin screens (${width}px)`, errors.slice(0, 3).join(" | "));
    await ctx.close();
  });
}

test("day theme: contrast audit on player + admin screens @390px", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 820 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", baseURL: `http://127.0.0.1:${process.env.E2E_WEB_PORT || 4216}/next/` });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem("sq:theme", "day"));
  await login(page, W().admin.phone);
  for (const [label, id] of PLAYER_SCREENS) { await tab(page, label); await probe(page, id, 390, "day"); }
  await tab(page, "ניהול");
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await probe(page, "admin-round", 390, "day");
  await ctx.close();
});

test("sheets: profile, inbox, queue, team builder — overflow + targets @360px", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", baseURL: `http://127.0.0.1:${process.env.E2E_WEB_PORT || 4216}/next/` });
  const page = await ctx.newPage();
  await login(page, W().admin.phone);
  await page.getByRole("button", { name: "הפרופיל שלי" }).click();
  await probe(page, "sheet-profile", 360, "night");
  await page.locator(".sheet .sheet-head").getByRole("button", { name: "סגירה" }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "התראות" }).click();
  await probe(page, "sheet-inbox", 360, "night");
  await page.locator(".sheet .sheet-head").getByRole("button", { name: "סגירה" }).click();
  await page.waitForTimeout(500);
  await tab(page, "ניהול");
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await page.locator("button.li", { hasText: "מגרשים וקבוצות" }).click();
  await probe(page, "sheet-teams", 360, "night");
  await page.locator(".sheet .sheet-head").getByRole("button", { name: "סגירה" }).click();
  await page.waitForTimeout(500);
  await page.locator("button.li", { hasText: "נרשמים ותור" }).click();
  await probe(page, "sheet-queue", 360, "night");
  await ctx.close();
});

test("motion: honours prefers-reduced-motion", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 820 }, reducedMotion: "reduce", locale: "he-IL", baseURL: `http://127.0.0.1:${process.env.E2E_WEB_PORT || 4216}/next/` });
  const page = await ctx.newPage();
  await login(page, W().players[0].phone);
  const animated = await page.evaluate(() => {
    const els = [...document.querySelectorAll(".stadium .glow, .pulse-dot")];
    return els.filter((e) => getComputedStyle(e).animationName !== "none" && getComputedStyle(e).animationDuration !== "0s").length;
  });
  audit.reducedMotion = { stillAnimating: animated };
  save();
  if (animated) finding("Accessibility", "low", "Background animations keep running with 'reduce motion' on", `${animated} elements (drifting stadium glows / pulse dots) ignore prefers-reduced-motion.`);
  await ctx.close();
});
