// R05b · Batch 5 follow-up (decisions of 2026-12-07, third round): senior
// classification full-admin only, the assistants' activity log filtered on
// the server, registration controls in the round header (A1-05), the action
// centre's reconfirmation / payment shortcuts and restricted items, and
// scheduled-notification deletion (A1-21). Persisted state checked in the DB.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, adminHome, bundle, patchMatch, login, state, shot, toast } from "./h.js";
import { q, one, cleanup, round, oneTimers, register } from "./rh.js";

test.afterEach(cleanup);
const admin = () => adminApi();
const asst = () => apiAs(W().assistant.phone);
// The first screen ends where the bottom navigation bar starts.
const fold = async (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); const dock = document.querySelector("nav.dock"); return { bottom: Math.round(b.bottom + scrollY), fold: Math.round(dock ? dock.getBoundingClientRect().top : innerHeight) }; }, sel);

test("senior classification: assistants can't change it (server + UI), but still place players for the round", async ({ page }) => {
  const p = W().ones[0];
  await q("UPDATE players SET is_senior_pitch = false WHERE id = $1", [p.id]);
  const a = await asst();
  const r = await a("PATCH", `/api/admin/players/${p.id}`, { is_senior_pitch: true }, { raw: true });
  state("R05b assistant can't set the senior classification", "403 · full_admin_only", `${r.status} · ${r.body?.code}`);
  state("R05b … nothing saved", false, (await one("SELECT is_senior_pitch FROM players WHERE id = $1", [p.id])).is_senior_pitch);
  // The classic app resends the unchanged value with every save: still allowed.
  state("R05b unchanged value from an assistant is not refused", 200, (await a("PATCH", `/api/admin/players/${p.id}`, { is_senior_pitch: false, attack: 12 }, { raw: true })).status);
  state("R05b full admin changes it", 200, (await (await admin())("PATCH", `/api/admin/players/${p.id}`, { is_senior_pitch: true }, { raw: true })).status);
  state("R05b … saved", true, (await one("SELECT is_senior_pitch FROM players WHERE id = $1", [p.id])).is_senior_pitch);
  await (await admin())("PATCH", `/api/admin/players/${p.id}`, { is_senior_pitch: false });
  // Matchday placement stays with assistants.
  const m = await round("R05b", "2029-05-06", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(1, 5), 0);
  for (const x of ps) await register(m, x);
  state("R05b assistant still builds teams", 200, (await a("POST", `/api/admin/matches/${m.id}/autobalance`, {}, { raw: true })).status);
  const b = await bundle(m.id);
  const [t1, t2] = b.pitches[0].teams;
  const mover = t1.players[0];
  const moved = await a("POST", `/api/admin/teams/${t2.id}/players`, { playerId: mover.id }, { raw: true });
  state("R05b assistant moves a player between teams", 200, moved.status);
  state("R05b … the move is saved", t2.id, (await one("SELECT tp.team_id FROM team_players tp JOIN teams t ON t.id = tp.team_id JOIN pitches pi ON pi.id = t.pitch_id WHERE tp.player_id = $1 AND pi.match_id = $2", [mover.id, m.id]))?.team_id);
  // UI: the assistant sees the classification, not a switch.
  await login(page, W().assistant.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await page.locator("button.li", { hasText: p.name }).first().click();
  const ro = page.locator("#senior-readonly");
  state("R05b assistant sees the classification read-only", true, await ro.isVisible().catch(() => false));
  state("R05b … and no switch for it", 0, await page.getByRole("switch", { name: /שחקן מגרש בכיר/ }).count());
});

test("activity log: assistants get the matchday history only — filtered by the server, no amounts", async ({ page }) => {
  const m = await round("R05b log", "2029-05-13", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  for (const x of ps) await register(m, x);
  const r0 = await one("SELECT id FROM registrations WHERE match_id = $1 AND player_id = $2", [m.id, ps[0].id]);
  await (await admin())("PATCH", `/api/admin/registrations/${r0.id}`, { payment_confirmed: true });
  await (await admin())("PATCH", `/api/admin/players/${ps[1].id}`, { creditsDelta: 1, creditReason: "בדיקה" });
  await (await admin())("PATCH", `/api/admin/players/${ps[1].id}`, { creditsDelta: -1, creditReason: "בדיקה" });
  const a = await asst();
  const rows = await a("GET", "/api/admin/activity");
  const restricted = ["payment_confirmed", "payment_reversed", "credit_adjusted", "credit_granted", "credit_used", "admin_update_player",
    "admin_update_settings", "admin_publish_subscription", "admin_mark_signup_paid", "financial_item_resolved", "login"];
  const leaked = rows.filter((x) => restricted.includes(x.action)).map((x) => x.action);
  state("R05b assistant's log has no money / credits / roles / settings / logins", "[]", JSON.stringify([...new Set(leaked)]));
  state("R05b assistant's log still shows the matchday (registrations)", true, rows.some((x) => ["player_attending", "admin_create_match"].includes(x.action)));
  state("R05b no amounts reach assistants", "[]", JSON.stringify(rows.filter((x) => x.detail?.amount !== undefined || x.detail?.delta !== undefined).map((x) => x.action)));
  const money = await a("GET", "/api/admin/activity?group=money", undefined, { raw: true });
  state("R05b assistant asking for the money history is refused", 403, money.status);
  const withLogins = await a("GET", "/api/admin/activity?logins=1");
  state("R05b … and can't get logins either", 0, withLogins.filter((x) => x.action === "login").length);
  const full = await (await admin())("GET", "/api/admin/activity");
  state("R05b the full admin still sees money entries", true, full.some((x) => ["payment_confirmed", "credit_adjusted"].includes(x.action)));
  // UI
  await login(page, W().assistant.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  const log = page.locator("#activity-log");
  await log.waitFor();
  const chips = await log.locator(".hscroll button").allInnerTexts();
  state("R05b assistant's filters: all / rounds only", "הכל|מחזורים", chips.map((c) => c.trim()).join("|"));
  state("R05b the scope is explained", true, await page.locator("#log-scope").isVisible());
  await shot(page, "r05b-assistant-log");
});

test("registration in the round header: status visible, switches one tap away, main action on the first screen", async ({ page }) => {
  const m = await round("R05b reg", "2029-05-20", { teams: 2, size: 2, open: false });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  await patchMatch(m.id, { members_can_register: true, one_timers_can_register: true });
  for (const x of ps) await register(m, x);
  await patchMatch(m.id, { members_can_register: false, one_timers_can_register: false });
  await page.setViewportSize({ width: 360, height: 780 });
  await adminHome(page);
  await page.locator(".stage.now .swipe").waitFor();
  state("R05b no registration switches on the round screen itself", 0, await page.locator(".screen").getByRole("switch").count());
  state("R05b registration status in the header", true, /ההרשמה סגורה/.test(await page.locator("#registration-chip").innerText()));
  state("R05b closed registration said in the stage, with its button", true, await page.locator(".stage.now #registration-closed").getByRole("button", { name: "פתיחת ההרשמה" }).isVisible());
  const at = await fold(page, ".stage.now .swipe");
  state("R05b 'build teams' swipe is on the first screen (360×780)", true, at.bottom <= at.fold);
  await page.locator(".stage.now").getByRole("button", { name: "פתיחת ההרשמה" }).click();
  const s = page.locator(".sheet", { hasText: "הרשמה למנויים" });
  await s.getByRole("switch", { name: /הרשמה למנויים/ }).click();
  const offer = page.locator(".sheet", { hasText: "לשלוח פוש?" });
  if (await offer.waitFor({ state: "visible", timeout: 3000 }).then(() => true).catch(() => false)) await offer.getByRole("button", { name: "לא עכשיו" }).click();
  await toast(page, "ההרשמה נפתחה");
  state("R05b … opening saved", true, (await one("SELECT members_can_register FROM matches WHERE id = $1", [m.id])).members_can_register);
  // A stale screen can't silently overwrite another admin's switch (safeguard kept).
  const stale = await (await admin())("PATCH", `/api/admin/matches/${m.id}`, { members_can_register: false, expect: { members_can_register: "false" } }, { raw: true });
  state("R05b stale switch refused (409), nothing changed", "409 · true", `${stale.status} · ${(await one("SELECT members_can_register FROM matches WHERE id = $1", [m.id])).members_can_register}`);
  await shot(page, "r05b-registration-header");
});

test("action centre: reconfirmation names in place, oldest payments one tap away, restricted items marked for assistants", async ({ page, browser }) => {
  const m = await round("R05b ac", "2029-05-27", { teams: 2, size: 3 });
  const ps = await oneTimers(W().ones.slice(0, 6), 0);
  for (const x of ps) await register(m, x);
  const cur = await bundle(m.id);
  await (await admin())("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2029-06-03", starts_at: "20:00", location: cur.match.location, reconfirm: true, deadline: new Date(Date.now() + 864e5).toISOString(),
    expect: { match_date: cur.match.match_date, starts_at: String(cur.match.starts_at).slice(0, 5), location: cur.match.location || "" }
  });
  const pending = (await q("SELECT r.id FROM registrations r WHERE r.org_id = (SELECT org_id FROM matches WHERE id = $1) AND r.status = 'payment_pending'", [m.id])).length;
  await adminHome(page);
  const names = await page.locator("#reconfirm-names").innerText().catch(() => "");
  state("R05b who hasn't reconfirmed is listed without opening anything", true, names.includes(ps[0].name));
  if (pending > 3) {
    const g = page.locator("#payments");
    state("R05b long payment list: two oldest stay in place", 2, await g.locator("button", { hasText: "שולם" }).count());
    state("R05b … and the rest are one tap away", `עוד ${pending - 2}`, ((await page.locator("#payments-more").innerText()).match(/עוד \d+/) || [""])[0]);
  } else state("R05b payments to approve exist for this check", ">3", String(pending), false);
  await shot(page, "r05b-action-centre");
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const ap = await ctx.newPage();
  await adminHome(ap, W().assistant);
  const lockedItem = ap.locator("#payments[data-restricted=true]");
  state("R05b assistant: payments shown as the full admin's, no buttons", "restricted · 0", `${await lockedItem.isVisible().catch(() => false) ? "restricted" : "missing"} · ${await lockedItem.locator("button").count()}`);
  await ctx.close();
});

test("A1-21: deleting a scheduled notification — confirm, keep, pause instead, delete (persisted)", async ({ page }) => {
  const a = await admin();
  const mk = (title) => a("POST", "/api/admin/notifications/schedule", { title, body: "בדיקה", audienceType: "all", audienceLabel: "כולם", sendAt: new Date(Date.now() + 7 * 864e5).toISOString(), repeatEveryHours: 168 });
  const one1 = await mk("R05b מתוזמנת א");
  const id = one1.id || (await one("SELECT id FROM scheduled_notifications WHERE title = $1", ["R05b מתוזמנת א"])).id;
  await adminHome(page);
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "התראות" }).click();
  const row = page.locator(".li", { hasText: "R05b מתוזמנת א" });
  const ask = page.locator(".sheet", { hasText: "למחוק את ההתראה המתוזמנת?" });
  await row.getByRole("button", { name: "מחיקה" }).click();
  state("R05b delete asks first", true, await ask.isVisible({ timeout: 3000 }).catch(() => false));
  await ask.getByRole("button", { name: "השארה" }).click();
  await page.waitForTimeout(600);
  state("R05b 'keep' leaves it scheduled and active", "1 · true", `${(await q("SELECT 1 FROM scheduled_notifications WHERE id = $1", [id])).length} · ${(await one("SELECT active FROM scheduled_notifications WHERE id = $1", [id]))?.active}`);
  await row.getByRole("button", { name: "מחיקה" }).click();
  await ask.getByRole("button", { name: "השהיה במקום מחיקה" }).click();
  await toast(page, "ההתראה הושהתה");
  state("R05b 'pause instead' keeps it, paused", "1 · false", `${(await q("SELECT 1 FROM scheduled_notifications WHERE id = $1", [id])).length} · ${(await one("SELECT active FROM scheduled_notifications WHERE id = $1", [id]))?.active}`);
  await row.getByRole("button", { name: "מחיקה" }).click();
  await ask.getByRole("button", { name: "מחיקה", exact: true }).click();
  await toast(page, "ההתראה המתוזמנת נמחקה");
  state("R05b confirmed delete removes it", 0, (await q("SELECT 1 FROM scheduled_notifications WHERE id = $1", [id])).length);
  state("R05b … and it's gone from the screen", 0, await page.locator(".li", { hasText: "R05b מתוזמנת א" }).count());
});
