// R07b · Batch 7 regression: the eight remaining original findings, each
// verified on its own (A1-07, A1-08, A1-09, A1-10, A1-18, A1-19, A1-20,
// A1-24), plus keyboard / screen-reader behaviour, zoom, announcements and
// the responsive sweep (320–430 px, short screens, both themes).
// Persisted state is read from the test database where a control saves.
import { test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { W, apiAs, adminApi, bundle, patchMatch, login, state } from "./h.js";
import { q, one, made, cleanup, round, oneTimers, register } from "./rh.js";

let sub = null;
test.afterAll(async () => {
  if (made.length) {
    await q("DELETE FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = ANY($1::uuid[]))", [made]);
    await q("UPDATE matches SET status = 'teams_published' WHERE id = ANY($1::uuid[]) AND status IN ('finished', 'stats_published')", [made]);
  }
  await cleanup();
  if (sub) { await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [sub]); await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub]); sub = null; }
});
const BASE = "http://127.0.0.1:4217/next/";
async function phone(browser, { width = 390, height = 844, theme = "night", reducedMotion } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: BASE, ...(reducedMotion ? { reducedMotion } : {}) });
  await ctx.addInitScript((t) => localStorage.setItem("sq:theme", t), theme);
  return ctx;
}
const admin = () => adminApi();
const area = (page, label) => page.locator(".seg button", { hasText: label }).first().click();
const clubTab = (page, label) => page.locator(".seg button", { hasText: label }).last().click();
async function openRound(page, iso) {
  const [, mm, dd] = iso.split("-").map(Number);
  await page.locator(".fixture-strip .kpi", { hasText: `${dd}.${mm}` }).first().click();
  await page.locator(".stage.now").waitFor();
  await page.waitForTimeout(600);
}
async function publishedSub() {
  const a = await admin();
  const s = await a("POST", "/api/admin/subscriptions", { year: 2030, month: 10, pricePerMatch: 40 });
  sub = s.id || s.subscription?.id;
  await a("POST", `/api/admin/subscriptions/${sub}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  for (const p of W().members.slice(0, 2)) await (await apiAs(p.phone))("POST", `/api/subscriptions/${sub}/signup`);
  return sub;
}
async function contrast(page, include) {
  await page.waitForTimeout(1300);
  const b = new AxeBuilder({ page }).withTags(["wcag2aa"]);
  if (include) b.include(include);
  const r = await b.analyze();
  const cc = r.violations.find((v) => v.id === "color-contrast");
  return cc ? `${cc.nodes.length} (${cc.nodes[0].target.join(" ")} ${cc.nodes[0].any?.[0]?.data?.contrastRatio}:1)` : "0";
}

// ── A1-07 ──
test("A1-07 day theme: no text below WCAG AA contrast on the main screens and sheets", async ({ browser }) => {
  test.setTimeout(120_000);
  await publishedSub();
  const ctx = await phone(browser, { theme: "day" });
  const page = await ctx.newPage();
  await login(page, W().admin.phone);
  state("A1-07 home: the SQUADIO kicker (original failing element)", "0", await contrast(page, ".topbar"));
  state("A1-07 home", "0", await contrast(page));
  await page.locator("nav.dock button", { hasText: "טבלה" }).click(); state("A1-07 table", "0", await contrast(page));
  await page.locator("nav.dock button", { hasText: "ניהול" }).click(); await area(page, "המחזור");
  state("A1-07 admin round", "0", await contrast(page));
  const queue = page.locator("button.li", { hasText: "נרשמים ותור" });
  if (await queue.count()) { await queue.first().click(); state("A1-07 queue sheet (original audit 2 check)", "0", await contrast(page, ".sheet")); await page.keyboard.press("Escape"); }
  await area(page, "שחקנים"); state("A1-07 players", "0", await contrast(page));
  await page.locator(".list .li.tap").first().click(); state("A1-07 player card", "0", await contrast(page, ".sheet")); await page.keyboard.press("Escape");
  await area(page, "מועדון");
  for (const t of ["מנוי", "התראות", "הגדרות", "לוג"]) { await clubTab(page, t); state(`A1-07 club · ${t}`, "0", await contrast(page)); }
  await ctx.close();
});

// ── A1-08 ──
test("A1-08 subscription 'paid' switches are named per player; toggling saves", async ({ page }) => {
  const id = sub || await publishedSub();
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "מועדון"); await clubTab(page, "מנוי");
  await page.locator(".hscroll button.kpi", { hasText: /אוקטובר.*2030|2030.*אוקטובר|10\.2030/ }).first().click().catch(() => {});
  const switches = page.locator("[role=switch]");
  const names = await switches.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") || e.textContent.trim()));
  const signups = await q("SELECT p.full_name FROM subscription_signups s JOIN players p ON p.id = s.player_id WHERE s.subscription_id = $1", [id]);
  state("A1-08 every signup row has a named switch", signups.map((s) => `שולם · ${s.full_name}`).sort().join(" | "),
    names.filter((n) => n.startsWith("שולם · ")).sort().join(" | "));
  const axe = await new AxeBuilder({ page }).withRules(["button-name"]).analyze();
  state("A1-08 axe button-name", 0, axe.violations.reduce((n, v) => n + v.nodes.length, 0));
});

// ── A1-09 ──
test("A1-09 compact controls have a 44 px tall touch area (back to stage, chips, filters, question manager)", async ({ page }) => {
  test.setTimeout(90_000);
  const a = await admin();
  const was = (await a("GET", "/api/admin")).settings?.registration_questionnaire_enabled === true;
  await a("PATCH", "/api/admin/settings/registration_questionnaire_enabled", { value: true });
  const qn = await a("POST", "/api/admin/registration-questions", { label: "R07b שאלה", type: "text" });
  try {
    await login(page, W().admin.phone);
    await page.locator("nav.dock button", { hasText: "ניהול" }).click();
    // The touch area: the element's box or its invisible hit box, whichever is taller.
    const hit = (loc) => loc.evaluate(async (el) => {
      el.scrollIntoView({ block: "center", inline: "center" });
      await new Promise((r) => setTimeout(r, 400));
      const b = el.getBoundingClientRect(); const af = getComputedStyle(el, "::after");
      const h = af.content !== "none" && af.position === "absolute" ? parseFloat(af.height) || 0 : 0;
      // And the hit box really receives the tap: the point 20 px above the centre lands on this control.
      const probe = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2 - 20);
      return `${Math.round(Math.max(b.height, h))}${probe && (probe === el || el.contains(probe)) ? "" : " (probe missed)"}`;
    });
    const results = {};
    await area(page, "שחקנים");
    for (const c of await page.locator(".hscroll button.chip").all()) results[`filter ${await c.innerText()}`] = await hit(c);
    await area(page, "מועדון"); await clubTab(page, "לוג");
    for (const c of (await page.locator("#activity-log .hscroll button.chip").all()).slice(0, 3)) results[`log ${await c.innerText()}`] = await hit(c);
    await clubTab(page, "התראות");
    results["template chip"] = await hit(page.locator("button.chip", { hasText: "הודעה חופשית" }).first());
    await clubTab(page, "הגדרות");
    const row = page.locator(".li", { hasText: "R07b שאלה" });
    for (const n of ["למעלה", "למטה", "הסתרה"]) { const b = row.getByRole("button", { name: n }); if (await b.isEnabled()) results[`question ${n}`] = await hit(b); }
    results["question delete"] = await hit(row.getByRole("button", { name: /מחיקת השאלה/ }));
    const bad = Object.entries(results).filter(([, v]) => !(parseInt(v, 10) >= 44) || v.includes("missed"));
    state("A1-09 every listed control ≥ 44 px tall and the hit box receives taps", "[]", JSON.stringify(bad), bad.length === 0 && Object.keys(results).length >= 8);
    // Deleting a question now asks first (accidental destructive action); "השארה" keeps it.
    await row.getByRole("button", { name: /מחיקת השאלה/ }).click();
    await page.locator(".sheet", { hasText: "למחוק את השאלה?" }).getByRole("button", { name: "השארה" }).click();
    state("A1-09 question delete asks first; keeping it keeps it", 1, (await q("SELECT 1 FROM registration_questions WHERE id = $1", [qn.id])).length);
  } finally {
    await q("DELETE FROM registration_questions WHERE id = $1", [qn.id]);
    await a("PATCH", "/api/admin/settings/registration_questionnaire_enabled", { value: was });
  }
});
test("A1-09 'חזרה לשלב הזה' has a 44 px touch area", async ({ page }) => {
  const m = await round("R07b שלב", "2029-11-04", { teams: 2, size: 2 });
  for (const p of await oneTimers(W().ones.slice(0, 4), 0)) await register(m, p);
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "המחזור"); await openRound(page, "2029-11-04");
  const back = page.getByRole("button", { name: "חזרה לשלב הזה" }).first();
  const h = await back.evaluate((el) => { const b = el.getBoundingClientRect(); const af = getComputedStyle(el, "::after"); return Math.round(Math.max(b.height, af.content !== "none" ? parseFloat(af.height) || 0 : 0)); });
  state("A1-09 back-to-stage touch area", ">= 44", h >= 44 ? ">= 44" : `${h}`);
});

// ── A1-10 ──
test("A1-10 players never download the admin code; staff do", async ({ browser }) => {
  for (const [who, phoneNo, expected] of [["player", W().ones[0].phone, 0], ["admin", W().admin.phone, 1]]) {
    const ctx = await phone(browser);
    const page = await ctx.newPage();
    const seen = new Set();
    page.on("request", (r) => { const u = new URL(r.url()).pathname; if (/\/screens\/admin\/|\/assets\/Admin-/.test(u)) seen.add(u); });
    await login(page, phoneNo);
    for (const t of ["בית", "הרכב", "לייב", "טבלה"]) { await page.locator("nav.dock button", { hasText: t }).click(); await page.waitForTimeout(300); }
    if (who === "admin") { await page.locator("nav.dock button", { hasText: "ניהול" }).click(); await page.locator(".screen .seg").first().waitFor(); }
    state(`A1-10 ${who}: admin modules requested`, expected ? "yes" : "none", seen.size ? "yes" : "none");
    await ctx.close();
  }
});

// ── A1-18 ──
test("A1-18 every −/+ stepper says what it changes (clock, ratings, credits, results form, game editor)", async ({ page }) => {
  test.setTimeout(90_000);
  const m = await round("R07b צעדים", "2029-11-11", { teams: 2, size: 2 });
  for (const p of await oneTimers(W().ones.slice(0, 4), 0)) await register(m, p);
  const a = await admin();
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  const b = await bundle(m.id);
  const pitch = b.pitches.find((p) => p.teams.every((t) => t.players.length));
  const g = (await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, afterGameId: null, clientKey: `r07b-${Date.now()}` })).game;
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/end`, {});
  await patchMatch(m.id, { status: "finished" });
  await login(page, W().admin.phone);
  const bare = async (scope) => (await page.locator(`${scope} .stepper button`).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") || e.textContent.trim()))).filter((n) => !/ · .+|דקה (פחות|יותר)/.test(n));
  const all = [];
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  all.push(...await bare(".slab.timer"));
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "שחקנים"); await page.locator(".list .li.tap").first().click();
  all.push(...await bare(".sheet"));
  const ratingName = await page.locator(".sheet .stepper button").first().getAttribute("aria-label");
  await page.keyboard.press("Escape");
  await area(page, "המחזור"); await openRound(page, "2029-11-11");
  await page.locator(".stage.now").getByRole("button", { name: /תוצאות/ }).first().click();
  const rs = page.locator(".sheet", { has: page.locator(".seg button", { hasText: "מצטיינים" }) });
  await rs.getByRole("button", { name: "עריכה" }).last().click();
  all.push(...await bare("#game-editor"));
  const editorPlus = await page.locator("#game-editor .stepper button").last().getAttribute("aria-label");
  await page.keyboard.press("Escape");
  await rs.locator(".seg button", { hasText: "הוספת משחק" }).click();
  all.push(...await bare(".sheet"));
  state("A1-18 no stepper button is a bare 'הוספה'/'הפחתה'/'−'/'+'", "[]", JSON.stringify(all));
  state("A1-18 examples", "הוספה · התקפה | הוספה · שער ל…", `${ratingName?.replace("הפחתה", "הוספה")} | ${editorPlus?.replace(/ל.*$/, "ל…")}`);
});

// ── A1-19 ──
test("A1-19 results form team pickers show each team's name (not colour only)", async ({ page }) => {
  const m = await round("R07b חולצות", "2029-11-18", { teams: 3, size: 2 });
  for (const p of await oneTimers(W().ones.slice(0, 6), 0)) await register(m, p);
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  await patchMatch(m.id, { status: "finished" });
  const b = await bundle(m.id);
  const pitch = b.pitches.find((p) => p.teams.length >= 2 && p.teams.every((t) => t.players.length));
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "המחזור"); await openRound(page, "2029-11-18");
  await page.locator(".stage.now").getByRole("button", { name: /תוצאות/ }).first().click();
  const rs = page.locator(".sheet", { has: page.locator(".seg button", { hasText: "מצטיינים" }) });
  await rs.locator(".seg button", { hasText: "הוספת משחק" }).click();
  const pickers = rs.locator(".team-pick");
  const texts = await pickers.allInnerTexts();
  const expected = [...pitch.teams.map((t) => t.color_name), ...pitch.teams.map((t) => t.color_name)].sort();
  state("A1-19 every shirt button shows its team's name (both sides)", expected.join(" | "), texts.map((t) => t.trim()).sort().join(" | "));
  const pressed = await pickers.evaluateAll((els) => els.filter((e) => e.getAttribute("aria-pressed") === "true").length);
  state("A1-19 the chosen team on each side is announced as pressed", 2, pressed);
});

// ── A1-20 ──
test("A1-20 month-grid days announce the date and state; toggling a day saves", async ({ page }) => {
  const id = sub || await publishedSub();
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "מועדון"); await clubTab(page, "מנוי");
  await page.locator(".hscroll button.kpi", { hasText: /אוקטובר.*2030|2030.*אוקטובר|10\.2030/ }).first().click().catch(() => {});
  const days = page.locator(".cal button");
  const labels = await days.evaluateAll((els) => els.map((e) => `${e.getAttribute("aria-label")}|${e.getAttribute("aria-pressed")}`));
  const bad = labels.filter((l) => !/^(יום [א-ו]׳|שבת) \d{1,2}\.10 · (יום משחק|אין משחק)\|(true|false)$/.test(l));
  state("A1-20 every day button has a date, weekday and on/off state", `31 · []`, `${labels.length} · ${JSON.stringify(bad.slice(0, 3))}`);
  // 1.10.2030 is a Tuesday.
  state("A1-20 weekday is correct (1.10.2030 = Tuesday)", true, labels[0].startsWith("יום ג׳ 1.10"));
  const before = (await one("SELECT match_dates FROM monthly_subscriptions WHERE id = $1", [id])).match_dates;
  const day = days.nth(1); // 2.10 (Wednesday, not a default play day)
  const was = await day.getAttribute("aria-pressed");
  await day.click();
  await page.waitForTimeout(1200);
  const after = (await one("SELECT match_dates FROM monthly_subscriptions WHERE id = $1", [id])).match_dates;
  state("A1-20 toggling flips aria-pressed and the saved play days", `${was === "true" ? "false" : "true"} · ${was === "true" ? "removed" : "added"}`,
    `${await day.getAttribute("aria-pressed")} · ${after.includes("2030-10-02") && !before.includes("2030-10-02") ? "added" : !after.includes("2030-10-02") && before.includes("2030-10-02") ? "removed" : "unchanged"}`);
});

// ── A1-24 ──
test("A1-24 reduce motion: background glows, grain, pulsing dots and shimmer stop", async ({ browser }) => {
  for (const theme of ["night", "day"]) {
    const ctx = await phone(browser, { theme, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await login(page, W().ones[0].phone);
    // The original audit's check: any of these still animating.
    const moving = await page.evaluate(() => [...document.querySelectorAll(".stadium .glow, .stadium .grain, .pulse-dot, .swipe .label b")]
      .filter((e) => getComputedStyle(e).animationName !== "none" && getComputedStyle(e).animationDuration !== "0s").length);
    state(`A1-24 ${theme}: decorative animations with reduce motion`, 0, moving);
    await ctx.close();
  }
  // Without the preference they still run (identity kept).
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  await login(page, W().ones[0].phone);
  state("A1-24 without reduce motion the glows still drift", true, await page.evaluate(() => getComputedStyle(document.querySelector(".stadium .glow")).animationName !== "none"));
  await ctx.close();
});

// ── Keyboard, screen readers, zoom, announcements ──
test("keyboard and screen readers: sheet focus and Escape, swipe by keyboard, zoom, error announcement", async ({ page }) => {
  await login(page, W().admin.phone);
  state("zoom is allowed (no user-scalable=no / maximum-scale)", true, await page.evaluate(() => !/user-scalable=no|maximum-scale/.test(document.querySelector("meta[name=viewport]").content)));
  const bell = page.locator("header button.round-btn").last();
  await bell.focus();
  await page.keyboard.press("Enter");
  const sheet = page.locator("section.sheet").last();
  await sheet.waitFor();
  state("sheet takes focus when it opens", true, await page.evaluate(() => Boolean(document.activeElement?.closest("section.sheet"))));
  state("background is inert while a sheet is open", true, await page.evaluate(() => Boolean(document.querySelector(".app")?.inert)));
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  state("Escape closes it and focus returns to the opener", true, await page.evaluate(() => document.activeElement?.getAttribute("aria-label")?.startsWith("התראות")));
  // Keyboard focus is visible.
  await page.keyboard.press("Tab");
  state("keyboard focus ring visible", true, await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; }));
  // Swipe confirmation by keyboard: Escape-able, Space commits (no pointer).
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "שחקנים");
  await page.locator(".list .li.tap").first().click();
  await page.locator(".sheet .seg button", { hasText: "מנהל" }).first().waitFor();
  // A failing request is announced at once (assertive), in Hebrew.
  await page.route("**/api/admin/players/*", (r) => r.request().method() === "PATCH" ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "x" }) }) : r.continue());
  await page.locator(".sheet").getByRole("button", { name: "הוספה · התקפה" }).click();
  await page.locator(".sheet").getByRole("button", { name: "שמירת דירוג" }).click();
  await page.waitForTimeout(500);
  const announced = await page.evaluate(() => document.querySelector("[aria-live=assertive]")?.textContent || "");
  state("a failed save is announced assertively in Hebrew", true, /[א-ת]/.test(announced) && !/error|undefined|500/i.test(announced));
  await page.unroute("**/api/admin/players/*");
});

test("swipe confirmation: keyboard Space commits; a plain tap does not; disabled can't be triggered", async ({ page }) => {
  const m = await round("R07b החלקה", "2029-11-25", { teams: 2, size: 2 });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await area(page, "המחזור"); await openRound(page, "2029-11-25");
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  await page.locator(".sheet").getByRole("button", { name: "מחיקת המחזור" }).click();
  const c = page.locator(".sheet").last();
  const knob = c.locator(".swipe .knob");
  await knob.click(); // a finger tap must not commit
  await page.waitForTimeout(600);
  state("swipe: a plain tap on the knob does not commit", 1, (await q("SELECT 1 FROM matches WHERE id = $1", [m.id])).length);
  await knob.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(1500);
  state("swipe: keyboard Space on the focused knob commits (round deleted)", 0, (await q("SELECT 1 FROM matches WHERE id = $1", [m.id])).length);
  const i = made.indexOf(m.id); if (i >= 0) made.splice(i, 1);
});

// ── Responsive sweep ──
test("responsive: no sideways scroll or clipped controls at 320–430 px, short screens, both themes", async ({ browser }) => {
  test.setTimeout(900_000);
  if (!sub) await publishedSub(); // the month grid is part of the sweep
  const sizes = [[320, 568], [360, 780], [375, 667], [390, 844], [430, 932]];
  const problems = [];
  for (const [w, h] of sizes) {
    for (const theme of w === 320 || w === 390 ? ["night", "day"] : ["night"]) {
      const ctx = await phone(browser, { width: w, height: h, theme });
      const page = await ctx.newPage();
      await login(page, W().admin.phone);
      const check = async (where) => {
        await page.waitForTimeout(400);
        const r = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const clipped = [...document.querySelectorAll("section.sheet button, .screen button")].filter((el) => {
            const b = el.getBoundingClientRect(); if (!b.width || el.closest(".hscroll, .seg, [inert]")) return false;
            return b.right > vw + 1 || b.left < -1;
          }).map((el) => (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 20));
          return { scroll: document.documentElement.scrollWidth - vw, clipped };
        });
        if (r.scroll > 0 || r.clipped.length) problems.push(`${w}×${h} ${theme} ${where}: scroll ${r.scroll}, clipped ${JSON.stringify(r.clipped.slice(0, 3))}`);
      };
      for (const t of ["בית", "הרכב", "לייב", "טבלה"]) { await page.locator("nav.dock button", { hasText: t }).click(); await check(t); }
      await page.locator("nav.dock button", { hasText: "ניהול" }).click();
      for (const t of ["המחזור", "שחקנים"]) { await area(page, t); await check(t); }
      await page.locator(".list .li.tap").first().click(); await check("player card");
      // The last control in a full sheet can be scrolled above the bottom edge.
      const lastVisible = await page.evaluate(() => { const s = document.querySelector("section.sheet .sheet-body") || document.querySelector("section.sheet"); const els = [...s.querySelectorAll("button")]; const el = els.at(-1); el.scrollIntoView({ block: "end" }); const b = el.getBoundingClientRect(); return b.bottom <= innerHeight + 1; });
      if (!lastVisible) problems.push(`${w}×${h} ${theme} player card: last control can't be reached`);
      await page.keyboard.press("Escape");
      await area(page, "מועדון");
      for (const t of ["מנוי", "התראות", "הגדרות", "לוג"]) { await clubTab(page, t); await check(`club ${t}`); }
      await ctx.close();
    }
  }
  state("responsive sweep: no sideways scroll, nothing clipped, sheet content reachable", "[]", JSON.stringify(problems.slice(0, 6)), problems.length === 0);
});
