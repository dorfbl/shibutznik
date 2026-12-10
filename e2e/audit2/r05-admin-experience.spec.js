// R05 · Remediation batch 5 — the assistant permission matrix (D1), the
// "דורש טיפול" action centre, next-step guidance, the registration control,
// invitations, the readable activity log, auto-refresh while resolving, and
// the swipe-timing investigation. Persisted state checked in the database.
import { test, expect } from "@playwright/test";
import { W, apiAs, adminApi, adminHome, bundle, patchMatch, login, sheet, state, shot, swipe, toast } from "./h.js";
import { q, one, made, cleanup, round, oneTimers, register, cancel, reg, published, notices, invariants } from "./rh.js";

test.afterEach(cleanup);
const admin = () => adminApi();
const asst = () => apiAs(W().assistant.phone);

// ── D1: the permission matrix, endpoint by endpoint and field by field ──
test("D1: assistants run the matchday; money, roles, settings and deletions are refused (nothing saved)", async () => {
  const a = await asst();
  // The assistant is not a member — permissions don't depend on membership.
  await q("UPDATE players SET is_monthly_member = false WHERE id = $1", [W().assistant.id]);
  const lastPrice = Number((await one("SELECT one_time_price FROM matches WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1", [W().org]))?.one_time_price ?? 39);

  // Allowed: create a round with the club's price (no price field).
  const created = await a("POST", "/api/admin/matches", { title: "R05 עוזרת", matchDate: "2028-12-03", startsAt: "20:00", location: "מגרש", teamsPerPitch: 2, playersPerTeam: 2 }, { raw: true });
  state("D1 assistant creates a round", 201, created.status);
  const m = created.body.match; made.push(m.id);
  state("D1 … with the club's current price", lastPrice, Number(m.one_time_price));
  const refusedPrice = await a("POST", "/api/admin/matches", { title: "x", matchDate: "2028-12-04", oneTimePrice: 1 }, { raw: true });
  state("D1 assistant can't set a price when creating", 403, refusedPrice.status);
  // Allowed: registration switches, join decisions, postponement, deadline.
  state("D1 assistant opens registration", 200, (await a("PATCH", `/api/admin/matches/${m.id}`, { members_can_register: true, one_timers_can_register: true, expect: { members_can_register: "false", one_timers_can_register: "false" } }, { raw: true })).status);
  const ps = await oneTimers(W().ones.slice(0, 5), 0);
  for (const p of ps.slice(0, 4)) await register(m, p);
  const b = await bundle(m.id);
  const pp = await a("POST", `/api/admin/matches/${m.id}/postpone`, { match_date: "2028-12-10", starts_at: "20:00", location: "מגרש", reconfirm: true, deadline: new Date(Date.now() + 864e5).toISOString(),
    expect: { match_date: b.match.match_date, starts_at: String(b.match.starts_at).slice(0, 5), location: b.match.location || "" } }, { raw: true });
  state("D1 assistant postpones", 200, pp.status);
  state("D1 assistant moves the reconfirmation deadline", 200, (await a("POST", `/api/admin/matches/${m.id}/reconfirm/deadline`, { deadline: new Date(Date.now() + 2 * 864e5).toISOString() }, { raw: true })).status);
  // Allowed: teams, publish, live, results.
  state("D1 assistant builds teams", 200, (await a("POST", `/api/admin/matches/${m.id}/autobalance`, {}, { raw: true })).status);
  const cur = (await bundle(m.id)).match;
  state("D1 assistant publishes lineups", 200, (await a("PATCH", `/api/admin/matches/${m.id}`, { status: "teams_published", expect: { status: cur.status } }, { raw: true })).status);
  const pitch = (await bundle(m.id)).pitches[0];
  state("D1 assistant records a game", true, (await a("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, teamAGoals: 1, teamBGoals: 0 }, { raw: true })).status < 300);
  state("D1 assistant removes a player (no money fields)", 200, (await a("PATCH", `/api/admin/registrations/${(await reg(m.id, ps[3])).id}`, { status: "cancelled", cancellation_reason: "לא הגיע" }, { raw: true })).status);

  // Refused — and nothing saved.
  const refusals = [
    ["price on an existing round", "PATCH", `/api/admin/matches/${m.id}`, { one_time_price: 1, expect: { one_time_price: String(cur.one_time_price) } }],
    ["payment link on a round", "PATCH", `/api/admin/matches/${m.id}`, { payment_link: "https://x.test", expect: { payment_link: "" } }],
    ["approve a payment", "PATCH", `/api/admin/registrations/${(await reg(m.id, ps[0])).id}`, { payment_confirmed: true }],
    ["grant a cancellation credit", "PATCH", `/api/admin/registrations/${(await reg(m.id, ps[3])).id}`, { cancellation_review: "אושר זיכוי", credited: true }],
    ["send a payment link", "POST", `/api/admin/registrations/${(await reg(m.id, ps[0])).id}/payment-link`, {}],
    ["change credits", "PATCH", `/api/admin/players/${ps[4].id}`, { credits: 5 }],
    ["change membership", "PATCH", `/api/admin/players/${ps[4].id}`, { is_monthly_member: true }],
    ["make themselves a full admin", "PATCH", `/api/admin/players/${W().assistant.id}`, { role: "admin" }],
    ["demote the club owner", "PATCH", `/api/admin/players/${W().admin2.id}`, { role: "player" }],
    ["rename a player", "PATCH", `/api/admin/players/${ps[4].id}`, { full_name: "שם אחר" }],
    ["block an active player", "PATCH", `/api/admin/players/${ps[4].id}`, { status: "blocked" }],
    ["delete a player", "DELETE", `/api/admin/players/${ps[4].id}`, undefined],
    ["see registration answers", "GET", `/api/admin/players/${ps[4].id}/registration-answers`, undefined],
    ["change club settings", "PATCH", "/api/admin/settings/player_stats_visible", { value: false }],
    ["edit the questionnaire", "POST", "/api/admin/registration-questions", { label: "x", type: "text" }],
    ["create a subscription month", "POST", "/api/admin/subscriptions", { year: 2029, month: 1 }],
    ["send a notification", "POST", "/api/admin/notifications/send", { audienceType: "all", title: "x", body: "y" }],
    ["close a pitch", "DELETE", `/api/admin/pitches/${pitch.id}`, undefined],
    ["delete a round", "DELETE", `/api/admin/matches/${m.id}`, { confirm: true }]
  ];
  for (const [label, method, path, body] of refusals) state(`D1 assistant can't ${label}`, 403, (await a(method, path, body, { raw: true })).status);
  const after = await one(`SELECT (SELECT one_time_price FROM matches WHERE id = $1) AS price, (SELECT payment_link FROM matches WHERE id = $1) AS link,
    (SELECT role FROM players WHERE id = $2) AS arole, (SELECT role FROM players WHERE id = $3) AS owner, (SELECT credits FROM players WHERE id = $4) AS credits,
    (SELECT full_name FROM players WHERE id = $4) AS name, (SELECT status FROM players WHERE id = $4) AS pstatus, (SELECT count(*)::int FROM pitches WHERE match_id = $1) AS pitches`,
  [m.id, W().assistant.id, W().admin2.id, ps[4].id]);
  state("D1 nothing refused was saved", `${cur.one_time_price} · none · stats_admin · admin · 0 · ${ps[4].name} · active`,
    `${after.price} · ${after.link || "none"} · ${after.arole} · ${after.owner} · ${after.credits} · ${after.name} · ${after.pstatus}`);
  state("D1 refusals explain who can do it (not a generic error)", true, /למנהל הראשי/.test((await a("PATCH", `/api/admin/players/${W().assistant.id}`, { role: "admin" }, { raw: true })).body?.error || ""));
  await q("UPDATE players SET is_monthly_member = true WHERE id = $1", [W().assistant.id]);
  await patchMatch(m.id, { status: "teams_published" }).catch(() => {});
  await q("DELETE FROM game_results WHERE pitch_id = $1", [pitch.id]);
});

test("D1: a join request is approved by the assistant; the last full admin can't be removed", async () => {
  // A join request (pending player).
  const phone = `0526${String(590000 + Math.floor(Math.random() * 9000)).padStart(6, "0")}`;
  const res = await fetch("http://127.0.0.1:3991/api/players", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fullName: "מבקש הצטרפות", phone, password: W().pw, joinCode: W().joinCode }) });
  const pending = await res.json();
  state("D1 assistant approves a join request", 200, (await (await asst())("PATCH", `/api/admin/players/${pending.id}`, { status: "active" }, { raw: true })).status);
  state("D1 … saved", "active", (await one("SELECT status FROM players WHERE id = $1", [pending.id])).status);
  // Last full admin: demote admin2, then the remaining admin can't demote themselves.
  await (await admin())("PATCH", `/api/admin/players/${W().admin2.id}`, { role: "player" });
  const last = await (await admin())("PATCH", `/api/admin/players/${W().admin.id}`, { role: "player" }, { raw: true });
  state("D1 the last full admin can't be demoted", 400, last.status);
  await (await admin())("PATCH", `/api/admin/players/${W().admin2.id}`, { role: "admin" });
  await (await admin())("DELETE", `/api/admin/players/${pending.id}`);
});

test("D1 in the assistant's screens: no inaccessible controls, money shown as waiting for the full admin", async ({ page }) => {
  const m = await round("R05", "2028-12-17", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 5), 0);
  for (const p of ps) await register(m, p);
  await cancel(m, ps[0], "R05 נסיעה");
  await adminHome(page, W().assistant);
  const center = page.locator("#action-center-routine");
  await expect(center).toBeVisible();
  const text = await center.innerText();
  state("D1 assistant sees money items as 'waiting for the full admin', no money buttons", true,
    /ממתין למנהל הראשי/.test(text) && (await center.getByRole("button", { name: "שולם" }).count()) === 0 && (await center.getByRole("button", { name: "זיכוי", exact: true }).count()) === 0);
  await page.locator(".fixture-strip .kpi.new").click();
  const create = sheet(page);
  state("D1 create-round sheet shows the club price, no price field", "no field · price shown",
    `${(await create.getByLabel("מחיר לחד־פעמי (₪)").count()) ? "field" : "no field"} · ${/המחיר של המועדון/.test(await create.innerText()) ? "price shown" : "?"}`);
  await page.keyboard.press("Escape");
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  state("D1 assistant's club area: activity log only", true, (await page.locator("#activity-log").isVisible()) && (await page.locator(".seg button", { hasText: "הגדרות" }).count()) === 0);
  await shot(page, "r05-assistant-club");
});

// ── The action centre ──
test("'דורש טיפול': prioritized, actionable, resolves in place, at the top of a phone screen", async ({ page }) => {
  const m = await round("R05", "2028-12-24", { teams: 2, size: 2, price: 25 });
  const ps = await oneTimers(W().ones.slice(0, 6), 0);
  // 4 seated owe money, 1 standby; one cancels → cancellation review.
  for (const p of ps.slice(0, 5)) await register(m, p);
  await cancel(m, ps[1], "R05 חתונה");
  await page.setViewportSize({ width: 360, height: 780 });
  await adminHome(page);
  // Routine decisions sit right after the stage card (main action first).
  const routine = page.locator("#action-center-routine");
  await expect(routine).toBeVisible();
  const stageTop = (await page.locator(".stages").boundingBox())?.y ?? 9999;
  state("Routine decisions follow the stage card; main stage action on the first two screens", true,
    ((await routine.boundingBox())?.y ?? 0) > stageTop && stageTop < 2 * 780);
  await shot(page, "r05-action-centre-registration", true);
  const pays = page.locator("#payments");
  state("Many payments collapse into one line with a count", true, (await pays.isVisible()) && /\d/.test(await pays.innerText()));
  await pays.getByRole("button", { name: "לאישור" }).click();
  const ps2 = sheet(page);
  await expect(ps2).toContainText("תשלומים");
  await ps2.locator(".li", { hasText: ps[2].name }).getByRole("button", { name: "שולם" }).click();
  await toast(page, "אושר");
  state("Payment approved from the shortcut (2 taps from the round screen)", true, (await reg(m.id, ps[2])).payment_confirmed);
  await page.keyboard.press("Escape");
  // The cancellation is shown in place, with its money state.
  const cancelCard = page.locator("#cancellations .slab", { hasText: "R05 חתונה" });
  state("Cancellation decision in place, labelled 'ממתין לאישור תשלום'", true, /ממתין לאישור תשלום/.test(await cancelCard.innerText()));
  await cancelCard.getByRole("button", { name: "בלי זיכוי" }).click();
  await toast(page, "סומן כמטופל");
  await expect(page.locator("#cancellations .slab", { hasText: "R05 חתונה" })).toHaveCount(0);
  state("Resolved review disappears", "טופל ללא זיכוי", (await reg(m.id, ps[1])).cancellation_review);

  // Publish lineups; one player cancels late; a second pitch exists but is empty.
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  await (await admin())("POST", `/api/admin/matches/${m.id}/pitches`, {});
  const b = await bundle(m.id);
  const onTeam = b.pitches[0].teams[0].players[0];
  await cancel(m, ps.find((p) => p.id === onTeam.id), "R05 חולה");
  await register(m, ps[5]);
  await page.reload();
  const short = page.locator("#short-teams");
  await expect(short).toBeVisible();
  state("Short teams: only the real one (an empty extra pitch isn't 'short')", 1, await short.locator(".li").count());
  state("Short team is in the urgent section, first, above the stage card, on the first screen", "short-teams · above · fold",
    `${await page.locator("#action-center [data-priority]").first().getAttribute("id")} · ${((await short.boundingBox()).y < (await page.locator(".stages").boundingBox()).y) ? "above" : "below"} · ${(await short.boundingBox()).y < 844 ? "fold" : "scroll"}`);
  await shot(page, "r05-action-centre-published");
  await short.getByRole("button", { name: "השלמה מהמתנה" }).click();
  await page.locator(".sheet", { hasText: "מי נכנס?" }).locator("button.li").first().click();
  await toast(page, "נכנס ל");
  await expect(page.locator("#short-teams")).toHaveCount(0);
  state("Filled team: alert gone, player on the team", true, (await bundle(m.id)).pitches[0].teams[0].players.length === 2);
  await invariants(m.id, "action centre");
});

test("next step and blockers per stage; registration closed from any stage in two taps", async ({ page }) => {
  const m = await round("R05", "2028-12-31", { teams: 2, size: 2, open: false });
  await adminHome(page);
  // Since the Batch 5 follow-up the closed registration is said once, in the
  // registration stage itself (not repeated in "הצעד הבא"), with its button.
  const closed = page.locator(".stage.now #registration-closed");
  state("Draft with closed registration says so, with 'פתיחה'", true, /סגורה/.test(await closed.innerText()) && (await closed.getByRole("button", { name: /ההרשמה סגורה.*פתיחת ההרשמה/ }).count()) === 1);
  await patchMatch(m.id, { members_can_register: true, one_timers_can_register: true });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  for (const p of ps) await register(m, p);
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await page.reload();
  state("Teams built and full: next step is publishing", true, /אפשר לפרסם/.test(await page.locator("#next-step").innerText()));
  // Close registration while building teams — without going back a stage.
  await page.locator("#registration-chip").click();
  const s = page.locator(".sheet", { hasText: "הרשמה למנויים" });
  await s.getByRole("switch", { name: /הרשמה למנויים/ }).click();
  await toast(page, "ההרשמה נסגרה");
  await s.getByRole("switch", { name: /הרשמה לחד־פעמיים/ }).click();
  await page.waitForTimeout(600);
  const saved = await one("SELECT members_can_register, one_timers_can_register, status FROM matches WHERE id = $1", [m.id]);
  state("Registration closed from the teams stage; stage unchanged", "false · false · teams_draft", `${saved.members_can_register} · ${saved.one_timers_can_register} · ${saved.status}`);
});

test("bench, reconfirmation and reminder shortcuts", async ({ page }) => {
  const m = await round("R05", "2029-01-07", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(6, 12), 0);
  for (const p of ps.slice(0, 4)) await register(m, p);
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { approved_pitch_count: 2 });
  await (await admin())("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: ps[4].id, status: "attending" });
  const cur = await bundle(m.id);
  await (await admin())("POST", `/api/admin/matches/${m.id}/postpone`, { match_date: "2029-01-14", starts_at: "20:00", location: cur.match.location, reconfirm: true, deadline: new Date(Date.now() + 864e5).toISOString(),
    expect: { match_date: cur.match.match_date, starts_at: String(cur.match.starts_at).slice(0, 5), location: cur.match.location || "" } });
  await adminHome(page);
  const bench = page.locator("#bench");
  state("Bench player shown with a direct action", true, (await bench.innerText()).includes(ps[4].name));
  await bench.getByRole("button", { name: "לשיבוץ" }).click();
  await expect(sheet(page)).toContainText("בונה הקבוצות");
  await page.keyboard.press("Escape");
  const rc = page.locator("#reconfirmations");
  await expect(rc).toContainText("ממתינים 5");
  await rc.getByRole("button", { name: "לטיפול" }).click();
  const rs = page.locator("#reconfirm-sheet");
  await rs.getByRole("button", { name: `${ps[0].name} אישר` }).click();
  await toast(page, "סומן כמגיע");
  state("Reconfirmed from the shortcut", "confirmed", (await reg(m.id, ps[0])).reconfirm_state);
  await page.keyboard.press("Escape");
  await expect(page.locator("#reconfirmations")).toContainText("ממתינים 4");
  // Payment reminder in one tap + confirm, only to who owes.
  await page.getByRole("button", { name: /^תשלומים/ }).click();
  await page.locator("#remind-unpaid").click();
  await page.locator(".sheet").getByRole("button", { name: "שליחה" }).click();
  await toast(page, "נשלחה תזכורת");
  const log = await one("SELECT n.id, n.recipient_count FROM notification_log n WHERE n.org_id = $1 AND n.title = 'תזכורת תשלום' ORDER BY n.created_at DESC LIMIT 1", [W().org]);
  const owes = (await bundle(m.id)).registrations.filter((r) => r.status === "payment_pending" && !r.payment_confirmed).length;
  state("Reminder reached exactly the players who owe", owes, log?.recipient_count);
});

test("invitation link: one tap from the players panel; the activity log reads like Hebrew", async ({ page }) => {
  await adminHome(page);
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  const card = page.locator("#invite-card");
  await expect(card).toBeVisible();
  state("Invite card on top of the players panel, with the club code", true, (await card.innerText()).includes(W().joinCode));
  await card.getByRole("button", { name: "העתקה" }).click();
  await toast(page, "הקישור הועתק");
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "לוג" }).click();
  const log = page.locator("#activity-log");
  await expect(log.locator(".li").first()).toBeVisible();
  const text = await log.innerText();
  state("Activity log: no raw action keys", false, /\b(admin|player|stats|credit)_[a-z_]+\b/.test(text));
  state("Activity log: logins hidden by default", false, /התחבר\/ה/.test(text));
  await log.getByRole("button", { name: "כספים" }).click();
  await page.waitForTimeout(800);
  const money = await log.innerText();
  state("Money filter shows financial actions, highlighted", true, /אישר\/ה תשלום|זיכוי/.test(money) && (await log.locator(".chip.gold").count()) > 0);
  await shot(page, "r05-activity-log");
});

test("auto-refresh while resolving: open sheet and unsaved form survive another admin's change", async ({ page }) => {
  const m = await round("R05", "2029-01-21", { teams: 2, size: 2, price: 20 });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  for (const p of ps) await register(m, p);
  await adminHome(page);
  await page.getByRole("button", { name: /^תשלומים/ }).click();
  const s = sheet(page);
  await expect(s.locator(".li", { hasText: ps[0].name }).getByRole("button", { name: "שולם" })).toBeVisible();
  // Another admin approves meanwhile.
  await (await apiAs(W().admin2.phone))("PATCH", `/api/admin/registrations/${(await reg(m.id, ps[0])).id}`, { payment_confirmed: true });
  await expect(s.locator(".li", { hasText: ps[0].name }).getByRole("button", { name: "שולם" })).toHaveCount(0, { timeout: 15000 });
  state("Payments sheet stayed open and updated by itself", true, await s.isVisible());
  await page.keyboard.press("Escape");
  // Unsaved text in the round editor survives a refresh caused by someone else.
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  const banner = sheet(page).getByLabel("הודעה לשחקנים");
  await banner.fill("טיוטה שלא נשמרה");
  await (await apiAs(W().admin2.phone))("PATCH", `/api/admin/registrations/${(await reg(m.id, ps[1])).id}`, { payment_confirmed: true });
  await page.waitForTimeout(12_000); // one staff refresh cycle (10 s)
  state("Unsaved form text kept across a background refresh", "טיוטה שלא נשמרה", await banner.inputValue());
});

test("swipe investigation: knob settle time measured; the settled check makes the swipe land", async ({ page }) => {
  const m = await round("R05", "2029-01-28", { teams: 2, size: 2 });
  await adminHome(page);
  await page.getByRole("button", { name: /מגרשים וקבוצות/ }).click();
  // A round with no pitches yet: open two, then close the second.
  for (let i = 0; i < 2; i++) { await page.getByRole("button", { name: "מגרש נוסף" }).click(); await page.waitForTimeout(700); }
  await sheet(page).locator(".seg button", { hasText: "מגרש 2" }).click();
  await sheet(page).locator(".btn.danger", { hasText: "סגירה" }).click();
  // Sample the knob's position for 1 s from the moment the confirm opens.
  const samples = await page.evaluate(() => new Promise((resolve) => {
    const out = []; const t0 = performance.now();
    const tick = () => {
      const k = [...document.querySelectorAll(".sheet .swipe .knob")].pop();
      if (k) out.push([Math.round(performance.now() - t0), Math.round(k.getBoundingClientRect().y)]);
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else resolve(out);
    };
    requestAnimationFrame(tick);
  }));
  const finalY = samples.at(-1)?.[1];
  const settleAt = [...samples].reverse().find(([, y]) => Math.abs(y - finalY) > 1)?.[0] ?? 0;
  // Recorded, not asserted: how long the confirm sheet's knob keeps moving.
  state("Swipe investigation: confirm knob settle time measured", true, samples.length > 0);
  const c = page.locator(".sheet", { hasText: "לסגור את" });
  await swipe(page, c);
  await page.waitForTimeout(800);
  state("With the settled check the swipe closes the pitch", 1, (await bundle(m.id)).pitches.length);
  test.info().annotations.push({ type: "knob-settle-ms", description: String(settleAt) });
});
