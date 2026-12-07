// U06 · Batch 6 measurement (before/after): the registration stage's main
// action (A1-05) and the LIVE screen (A1-03) on real phone sizes, night and
// day theme, with long player and team names and two active pitches.
// Run before and after (UX_LABEL=before|after); writes
// e2e/audit2-report/ux6/<label>/ (screenshots + metrics.json).
import { test } from "@playwright/test";
import fs from "node:fs";
import { W, apiAs, adminApi, bundle, patchMatch, login } from "./h.js";
import { q, made, cleanup, round, oneTimers, register } from "./rh.js";

const LABEL = process.env.UX_LABEL || "after";
const OUT = new URL(`../audit2-report/ux6/${LABEL}/`, import.meta.url);
const PHONES = { 320: 568, 360: 780, 375: 667, 390: 844, 430: 932 };
test.afterAll(cleanup);

function save(key, value) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = new URL("metrics.json", OUT);
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  all[key] = value;
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
}
async function phone(browser, width, theme = "night") {
  const ctx = await browser.newContext({ viewport: { width, height: PHONES[width] }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
  if (theme === "day") await ctx.addInitScript(() => localStorage.setItem("sq:theme", "day"));
  return ctx;
}

test("registration stage: is the main action on the first screen? (320–390)", async ({ browser }) => {
  test.setTimeout(120_000);
  const m = await round("U06", "2029-03-04", { teams: 2, size: 2, price: 30, open: false });
  // A realistic round name (the helper's "<label> <date>" wraps on 320 px like no real title does).
  await q("UPDATE matches SET title = 'מחזור 12' WHERE id = $1", [m.id]);
  const ps = await oneTimers(W().ones.slice(0, 6), 0);
  await patchMatch(m.id, { members_can_register: true, one_timers_can_register: true });
  for (const p of ps) await register(m, p);
  for (const closed of [false, true]) {
    if (closed) await patchMatch(m.id, { members_can_register: false, one_timers_can_register: false });
    for (const width of [320, 360, 375, 390]) {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await login(page, W().admin.phone);
      await page.locator("nav.dock button", { hasText: "ניהול" }).click();
      await page.locator(".seg button", { hasText: "המחזור" }).first().click();
      await page.locator(".stage.now .swipe").waitFor();
      await page.waitForTimeout(900);
      const name = `reg-${closed ? "closed" : "open"}-${width}`;
      await page.screenshot({ path: new URL(`${name}.png`, OUT).pathname });
      const r = await page.evaluate(() => {
        const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top + scrollY), bottom: Math.round(b.bottom + scrollY) }; };
        // The first screen ends where the bottom navigation bar starts.
        const dock = document.querySelector("nav.dock");
        const fold = Math.round(dock ? dock.getBoundingClientRect().top : innerHeight);
        const status = [...document.querySelectorAll(".screen button, .screen .chip, .screen [role=status]")].find((e) => /ההרשמה (פתוחה|סגורה)/.test(e.textContent || ""));
        const st = status?.getBoundingClientRect();
        return { fold, window: innerHeight, swipe: box(".stage.now .swipe"), scrollW: document.documentElement.scrollWidth, statusVisible: Boolean(st && st.top >= 0 && st.bottom <= fold) };
      });
      save(name, { ...r, onFirstScreen: r.swipe ? r.swipe.bottom <= r.fold : false });
      await ctx.close();
    }
  }
});

test("LIVE screen at 320–430 px, night and day, long names, two pitches", async ({ browser }) => {
  test.setTimeout(240_000);
  const m = await round("U06 לייב", "2029-03-11", { teams: 2, size: 2, open: true });
  const ps = await oneTimers(W().ones.slice(0, 8), 0);
  for (const p of ps) await register(m, p);
  const a = await adminApi();
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  let b = await bundle(m.id);
  const long = b.pitches[0].teams[0];
  const longPlayer = long.players[0];
  const oldName = longPlayer.full_name;
  await q("UPDATE teams SET color_name = 'סגול לילך מנצנץ' WHERE id = $1", [long.id]);
  await q("UPDATE players SET full_name = 'אלכסנדר בן־אברהם רוזנבלום' WHERE id = $1", [longPlayer.id]);
  try {
    b = await bundle(m.id);
    const pitch = b.pitches[0];
    const [A, B] = pitch.teams;
    const g = await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null, clientKey: `u06-${Date.now()}` });
    const gameId = g.game.id;
    await a("POST", `/api/pitches/${pitch.id}/games/${gameId}/goals`, { scorerId: A.players[0].id, expectLatest: true, clientKey: `u06-g1-${Date.now()}` });
    await a("POST", `/api/pitches/${pitch.id}/games/${gameId}/goals`, { scorerId: B.players[0].id, assistId: B.players[1]?.id, expectLatest: true, clientKey: `u06-g2-${Date.now()}` });
    for (const theme of ["night", "day"]) {
      for (const width of [320, 360, 375, 390, 430]) {
        if (theme === "day" && ![320, 390].includes(width)) continue;
        const ctx = await phone(browser, width, theme);
        const page = await ctx.newPage();
        await login(page, W().admin.phone);
        await page.locator("nav.dock button", { hasText: "לייב" }).click();
        await page.locator(".scoreboard").waitFor();
        await page.waitForTimeout(900);
        const name = `live-${theme}-${width}`;
        await page.screenshot({ path: new URL(`${name}.png`, OUT).pathname });
        await page.screenshot({ path: new URL(`${name}-full.png`, OUT).pathname, fullPage: true });
        const r = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const inside = (sel) => [...document.querySelectorAll(sel)].every((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.left >= -1 && b.right <= vw + 1; });
          const top = (sel) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().top + scrollY) : null; };
          const over = [];
          for (const el of document.querySelectorAll(".screen *")) {
            const b = el.getBoundingClientRect();
            if (!b.width || el.closest(".hscroll")) continue;
            if (b.right > vw + 1 || b.left < -1) over.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(" ")[0]}`);
          }
          const small = [];
          for (const el of document.querySelectorAll(".screen button")) {
            const b = el.getBoundingClientRect();
            if (b.width && (b.width < 40 || b.height < 40)) small.push(`${el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 14)} ${Math.round(b.width)}×${Math.round(b.height)}`);
          }
          return {
            vw, scrollW: document.documentElement.scrollWidth, fold: innerHeight, overflowing: [...new Set(over)].slice(0, 8),
            clockInside: inside(".timer"), scoreInside: inside(".scoreboard"), namesInside: inside(".scoreboard .tname"), goalButtonsInside: inside(".goal-pad button"),
            clockTop: top(".timer"), scoreTop: top(".scoreboard"), goalPadTop: top(".goal-pad"), smallButtons: small
          };
        });
        save(name, r);
        await ctx.close();
      }
    }
  } finally {
    await q("UPDATE players SET full_name = $2 WHERE id = $1", [longPlayer.id, oldName]);
  }
});
