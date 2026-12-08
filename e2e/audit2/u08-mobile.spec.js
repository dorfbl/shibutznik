// U08 · Batch 8 practical mobile pass: a realistic published round with
// open problems (a short team, payments to approve, a cancellation to review),
// looked at as the admin and as a player at 320×568, 360×780, 375×667,
// 390×844 and 430×932, night and day. Per screen: sideways scroll, controls
// hidden behind the navigation bar, where the first urgent item and the main
// action are, zoom allowed, Back closes a sheet (not the app), and the live
// goal buttons are reachable with a thumb. Screenshots → docs/ux/batch8/.
import { test } from "@playwright/test";
import fs from "node:fs";
import { W, adminApi, bundle, patchMatch, login, state } from "./h.js";
import { made, cleanup, round, oneTimers, register, cancel, reg } from "./rh.js";

const OUT = new URL("../../docs/ux/batch8/", import.meta.url);
const SIZES = (process.env.U08_SIZES ? process.env.U08_SIZES.split(",").map((x) => x.split("x").map(Number)) : [[320, 568], [360, 780], [375, 667], [390, 844], [430, 932]]);
let m = null;
test.afterAll(async () => {
  if (m) {
    const { q } = await import("./rh.js");
    await q("DELETE FROM goal_events WHERE game_id IN (SELECT g.id FROM game_results g JOIN pitches p ON p.id = g.pitch_id WHERE p.match_id = $1)", [m.id]);
    await q("DELETE FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = $1)", [m.id]);
  }
  await cleanup();
  void made;
});

async function measure(page) {
  return page.evaluate(() => {
    const dock = document.querySelector("nav.dock")?.getBoundingClientRect();
    const limit = dock ? dock.top : innerHeight;
    const scrollX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    // Controls that sit partly under the navigation bar even at the end of the page.
    const hidden = [];
    window.scrollTo(0, document.documentElement.scrollHeight);
    for (const el of document.querySelectorAll("main button, main a[href], main [role=switch]")) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height || el.closest("[inert]")) continue;
      if (b.bottom > limit + 1 && b.top < innerHeight) hidden.push((el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24));
    }
    window.scrollTo(0, 0);
    const vp = document.querySelector("meta[name=viewport]")?.content || "";
    return { scrollX, hiddenUnderDock: hidden.length, hidden: hidden.slice(0, 4), zoom: !/user-scalable=no|maximum-scale=1(\D|$)/.test(vp), dockTop: Math.round(limit) };
  });
}
const firstY = async (loc) => { const b = await loc.first().boundingBox().catch(() => null); return b ? Math.round(b.y) : null; };

test("U08 practical mobile pass: admin + player, 5 phones × night/day", async ({ browser }) => {
  test.setTimeout(600_000);
  const a = await adminApi();
  const ps = await oneTimers(W().ones.slice(0, 9), 0);
  m = await round("מחזור 14", "2031-10-05", { teams: 2, size: 2 });
  for (const p of ps) await register(m, p);
  await a("PATCH", `/api/admin/registrations/${(await reg(m.id, ps[0])).id}`, { payment_confirmed: true });
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { status: "teams_published" });
  await cancel(m, ps[0]); // late cancellation of a paid player: short team + review
  const b = await bundle(m.id);
  const pitch = b.pitches[0];
  const g = (await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, afterGameId: null, clientKey: `u08-${Date.now()}` })).game;
  void g;
  fs.mkdirSync(OUT, { recursive: true });
  const rows = [];
  for (const theme of ["night", "day"]) {
    for (const [w, h] of SIZES) {
      if (theme === "day" && ![320, 390].includes(w)) continue;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
      await ctx.addInitScript((t) => localStorage.setItem("sq:theme", t), theme);
      // Admin: round screen.
      const page = await ctx.newPage();
      await login(page, W().admin.phone);
      await page.locator("nav.dock button", { hasText: "ניהול" }).click();
      await page.locator(".seg button", { hasText: "המחזור" }).first().click();
      await page.locator(".fixture-strip .kpi", { hasText: "5.10" }).first().click().catch(() => {});
      await page.waitForTimeout(900);
      const adm = await measure(page);
      const urgentY = await firstY(page.getByText("דורש טיפול עכשיו"));
      await page.screenshot({ path: new URL(`${theme}-${w}x${h}-admin-round.jpg`, OUT).pathname, quality: 70, type: "jpeg" });
      // A sheet: open the short-team fill, then the phone's Back closes only it.
      const fillBtn = page.getByRole("button", { name: /השלמה מהמתנה/ }).first();
      let backOk = "n/a";
      if (await fillBtn.isVisible().catch(() => false)) {
        await fillBtn.click();
        await page.locator("section.sheet").first().waitFor();
        await page.screenshot({ path: new URL(`${theme}-${w}x${h}-admin-fill-sheet.jpg`, OUT).pathname, quality: 70, type: "jpeg" });
        const h0 = await page.evaluate(() => `${history.length} ${JSON.stringify(history.state)}`);
        await page.goBack();
        if (process.env.U08_DEBUG) console.log(`${w}: before Back ${h0} · after ${await page.evaluate(() => `${history.length} ${JSON.stringify(history.state)}`)}`);
        await page.waitForTimeout(600);
        const left = await page.locator("section.sheet").count();
        backOk = `${left} sheets · ${await page.locator("nav.dock").isVisible()}`;
        if (left) console.log(`${theme} ${w}x${h}: still open after Back → ${(await page.locator("section.sheet").first().innerText({ timeout: 2000 }).catch(() => "(closed meanwhile)")).slice(0, 120).replace(/\n/g, " / ")}`);
      }
      // Live: goal buttons reachable above the navigation bar.
      await page.locator("nav.dock button", { hasText: "לייב" }).click();
      await page.waitForTimeout(900);
      const live = await measure(page);
      const goalBtns = page.locator("main button", { hasText: /שער|גול/ });
      const goalBottom = await goalBtns.first().boundingBox().then((x) => x ? Math.round(x.y + x.height) : null).catch(() => null);
      await page.screenshot({ path: new URL(`${theme}-${w}x${h}-admin-live.jpg`, OUT).pathname, quality: 70, type: "jpeg" });
      await ctx.close();
      // Player who owes: home.
      const ctx2 = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
      await ctx2.addInitScript((t) => localStorage.setItem("sq:theme", t), theme);
      const pp = await ctx2.newPage();
      const owing = b.registrations.find((r) => r.status === "payment_pending");
      const who = ps.find((p) => p.id === owing?.player_id) || ps[1];
      await login(pp, who.phone);
      await pp.waitForTimeout(900);
      const home = await measure(pp);
      const payY = await firstY(pp.getByText(/לתשלום|לשלם|תשלום/));
      await pp.screenshot({ path: new URL(`${theme}-${w}x${h}-player-home.jpg`, OUT).pathname, quality: 70, type: "jpeg" });
      await ctx2.close();
      rows.push({ theme, size: `${w}×${h}`, dockTop: adm.dockTop, scrollX: Math.max(adm.scrollX, live.scrollX, home.scrollX),
        hiddenUnderDock: adm.hiddenUnderDock + live.hiddenUnderDock + home.hiddenUnderDock, zoom: adm.zoom && home.zoom,
        urgentFirstY: urgentY, back: backOk, goalBtnBottom: goalBottom, playerPaymentY: payY });
    }
  }
  console.table(rows);
  fs.writeFileSync(new URL("metrics.json", OUT), JSON.stringify(rows, null, 2));
  for (const r of rows) {
    state(`U08 ${r.theme} ${r.size}: no sideways scroll, nothing stuck under the navigation, zoom allowed`, "0 · 0 · true", `${r.scrollX} · ${r.hiddenUnderDock} · ${r.zoom}`);
    state(`U08 ${r.theme} ${r.size}: urgent item on the first screen; Back closes only the sheet`, "true · 0 sheets · true", `${r.urgentFirstY !== null && r.urgentFirstY < r.dockTop} · ${r.back}`);
    state(`U08 ${r.theme} ${r.size}: live goal buttons above the navigation; player's payment request on the first screen`, "true · true",
      `${r.goalBtnBottom !== null && r.goalBtnBottom <= r.dockTop} · ${r.playerPaymentY !== null && r.playerPaymentY < r.dockTop}`);
  }
});
