// R01 · Remediation batch 1 — data integrity under concurrency.
// Each test builds its own round(s) through the API and deletes them at the
// end, so it does not disturb the audit scenarios that run before it.
// Every check reads the stored state back from the server.
import { test, expect } from "@playwright/test";
import { W, apiAs, adminApi, apiFixture, bundle, playerInfo, state, patchMatch } from "./h.js";

const API = "http://127.0.0.1:3991";
const made = [];
async function round(opts) { const m = await apiFixture(opts); made.push(m.id); return m; }
test.afterEach(async () => {
  const a = await adminApi();
  while (made.length) await a("DELETE", `/api/admin/matches/${made.pop()}`, { confirm: true }, { raw: true });
});
async function setPlayer(p, fields) { await (await adminApi())("PATCH", `/api/admin/players/${p.id}`, fields); }
const regOf = (b, p) => b.registrations.find((r) => r.player_id === p.id);

/** A published round with two 1-player teams, ready for live recording. */
async function liveRound(date) {
  const a = await adminApi();
  const m = await round({ title: "R01 לייב", date, teams: 2, size: 1 });
  const [p1, p2] = W().ones.slice(12, 14);
  for (const p of [p1, p2]) await setPlayer(p, { credits: 1 });
  for (const p of [p1, p2]) await (await apiAs(p.phone))("POST", `/api/matches/${m.id}/register`, { attending: true });
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  const b = await patchMatch(m.id, { status: "teams_published" });
  const pitch = b.pitches[0];
  return { m, pitch, teams: pitch.teams, recorder: await apiAs(p1.phone), other: await apiAs(p2.phone) };
}

test("credits: one credit can't pay for two rounds registered at the same moment (N-G04)", async () => {
  const p = W().ones[14];
  await setPlayer(p, { credits: 1 });
  const r1 = await round({ title: "R01 א", date: "2027-02-07", teams: 2, size: 2 });
  const r2 = await round({ title: "R01 ב", date: "2027-02-14", teams: 2, size: 2 });
  const api = await apiAs(p.phone);
  await Promise.all([r1, r2].map((m) => api("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true })));
  const paid = [await bundle(r1.id), await bundle(r2.id)].filter((b) => regOf(b, p)?.payment_confirmed).length;
  const credits = Number((await playerInfo(p.id)).credits);
  state("R01 1 credit, 2 simultaneous rounds → exactly one paid, 0 credits left", "1 paid · 0 credits", `${paid} paid · ${credits} credits`);
});

test("credits: a triple tap on 'I'm coming' spends one credit and keeps the payment (duplicate requests)", async () => {
  const p = W().ones[15];
  await setPlayer(p, { credits: 2 });
  const m = await round({ title: "R01 ג", date: "2027-02-21", teams: 2, size: 2 });
  const api = await apiAs(p.phone);
  await Promise.all([1, 2, 3].map(() => api("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true })));
  const b = await bundle(m.id);
  const regs = b.registrations.filter((r) => r.player_id === p.id);
  const credits = Number((await playerInfo(p.id)).credits);
  state("R01 triple tap → one registration, paid, one credit spent", "1 reg · paid · 1 credit left",
    `${regs.length} reg · ${regs[0]?.payment_confirmed ? "paid" : "unpaid"} · ${credits} credit left`);
  // Tapping again later must not reset the place in line or the payment.
  const before = regs[0];
  await api("POST", `/api/matches/${m.id}/register`, { attending: true });
  const again = regOf(await bundle(m.id), p);
  state("R01 repeating 'I'm coming' keeps the place in line and the payment", "same time · paid",
    `${again.requested_at === before.requested_at ? "same time" : "moved to the back"} · ${again.payment_confirmed ? "paid" : "unpaid"}`);
});

test("credits: two admins adding the same player at once spend one credit", async () => {
  const p = W().ones[11];
  await setPlayer(p, { credits: 1 });
  const m = await round({ title: "R01 ד", date: "2027-02-28", teams: 2, size: 2 });
  const [a1, a2] = [await apiAs(W().admin.phone), await apiAs(W().admin2.phone)];
  await Promise.all([a1, a2].map((a) => a("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: p.id, status: "attending" }, { raw: true })));
  const reg = regOf(await bundle(m.id), p);
  const credits = Number((await playerInfo(p.id)).credits);
  state("R01 two admins add the same one-timer → paid once, 0 credits", "paid · 0 credits", `${reg?.payment_confirmed ? "paid" : "unpaid"} · ${credits} credits`);
});

test("queue: 'move to standby' sticks for a monthly member and keeps their payment (audit 1)", async () => {
  const [m1, m2] = W().members.slice(4, 6);
  for (const p of [m1, m2]) await setPlayer(p, { is_monthly_member: true });
  const m = await round({ title: "R01 ה", date: "2027-03-07", teams: 2, size: 1 });
  for (const p of [m1, m2]) await (await apiAs(p.phone))("POST", `/api/matches/${m.id}/register`, { attending: true });
  const a = await adminApi();
  const reg = regOf(await bundle(m.id), m1);
  await a("POST", `/api/admin/registrations/${reg.id}/standby`);
  await a("GET", "/api/admin"); // the screen load that used to undo it
  await a("GET", `/api/admin?matchId=${m.id}`);
  const after = regOf(await bundle(m.id), m1);
  state("R01 member moved to standby stays on standby after reloads", "standby · held", `${after.status} · ${after.held_on_standby ? "held" : "not held"}`);
  state("R01 benched member keeps payment_confirmed", true, after.payment_confirmed);
  // An admin moving them back is a new decision and clears the hold.
  await a("PATCH", `/api/admin/matches/${m.id}/registrations/reorder`, { registrationId: after.id, toIndex: 0 });
  const back = regOf(await bundle(m.id), m1);
  state("R01 reordering a held player by hand releases the hold", "not held", back.held_on_standby ? "held" : "not held");
});

test("live: two phones kicking off at once make one game (N-E01)", async () => {
  const { pitch, teams, recorder, other } = await liveRound("2027-03-14");
  const [A, B] = teams;
  const results = await Promise.all([recorder, other].map((api) =>
    api("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null }, { raw: true })));
  const g = await recorder("GET", `/api/pitches/${pitch.id}/games`);
  state("R01 simultaneous kick-off → one game", 1, g.games.length);
  state("R01 the second phone gets 409 'game_started' with the game, not a 5xx",
    "201 + 409 game_started", results.map((r) => (r.status === 409 ? `409 ${r.body?.code}` : r.status)).sort().join(" + "));
  // A retried / double-sent kick-off with the same key returns the same game.
  const retry = await Promise.all([1, 2].map(() => other("POST", `/api/pitches/${pitch.id}/games`,
    { teamAId: B.id, teamBId: A.id, afterGameId: g.games[0].id, clientKey: "r01-kick-retry" }, { raw: true })));
  const g2 = await recorder("GET", `/api/pitches/${pitch.id}/games`);
  state("R01 same kick-off sent twice (one key) → one new game, both answers name it", "2 games · same id",
    `${g2.games.length} games · ${retry[0].body?.game?.id === retry[1].body?.game?.id ? "same id" : "different ids"}`);
});

test("live: a rematch of the same two teams right after a 0:0 is a new game (no time window)", async () => {
  const { pitch, teams, recorder } = await liveRound("2027-03-15");
  const [A, B] = teams;
  const first = (await recorder("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null })).game;
  const rematch = await recorder("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: first.id }, { raw: true });
  const g = await recorder("GET", `/api/pitches/${pitch.id}/games`);
  state("R01 immediate 0:0 rematch of the same pairing → 201, two games", "201 · 2 games", `${rematch.status} · ${g.games.length} games`);
});

test("live: requests without the safety fields are refused (no client can bypass them)", async () => {
  const { pitch, teams, recorder } = await liveRound("2027-03-16");
  const [A, B] = teams;
  const legacyKick = await recorder("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id }, { raw: true });
  const first = (await recorder("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null })).game;
  const legacyGoal = await recorder("POST", `/api/pitches/${pitch.id}/games/${first.id}/goals`, { scorerId: A.players[0].id }, { raw: true });
  const g = await recorder("GET", `/api/pitches/${pitch.id}/games`);
  state("R01 kick-off without afterGameId → 428 client_outdated, Hebrew 'refresh' message", "428 client_outdated",
    `${legacyKick.status} ${legacyKick.body?.code}`);
  state("R01 goal without expectLatest/backfill → 428, not stored", "428 · 0 goals", `${legacyGoal.status} · ${g.goals.length} goals`);
  expect(legacyKick.body?.error).toMatch(/רעננו/);
  // Same goal sent twice with one key → recorded once.
  await Promise.all([1, 2].map(() => recorder("POST", `/api/pitches/${pitch.id}/games/${first.id}/goals`,
    { scorerId: A.players[0].id, expectLatest: true, clientKey: "r01-goal-retry" }, { raw: true })));
  const g2 = await recorder("GET", `/api/pitches/${pitch.id}/games`);
  const g1 = g2.games.find((x) => x.id === first.id);
  state("R01 same goal sent twice (one key) → one goal, score 1", "1 goal · score 1", `${g2.goals.length} goal · score ${g1.team_a_goals + g1.team_b_goals}`);
  // Round edits: a guarded field without "expect" is refused and nothing changes.
  const a = await adminApi();
  const before = (await bundle()).match;
  const blind = await a("PATCH", `/api/admin/matches/${before.id}`, { location: "שינוי עיוור" }, { raw: true });
  const after = (await bundle()).match;
  state("R01 round edit without 'expect' → 428, nothing changed", "428 · unchanged",
    `${blind.status} · ${after.location === before.location ? "unchanged" : "changed"}`);
});

test("live: a goal from a stale screen is refused, not put into the previous game (N-E02)", async () => {
  const { pitch, teams, recorder, other } = await liveRound("2027-03-21");
  const [A, B] = teams;
  const first = (await recorder("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null })).game;
  // Phone 2 records a goal in game 1 — fine, it's current.
  const scorer = A.players[0].id;
  const ok = await other("POST", `/api/pitches/${pitch.id}/games/${first.id}/goals`, { scorerId: scorer, expectLatest: true }, { raw: true });
  // Phone 1 starts game 2.
  const second = await recorder("POST", `/api/pitches/${pitch.id}/games`, { teamAId: B.id, teamBId: A.id, afterGameId: first.id }, { raw: true });
  // Phone 2 still shows game 1 and records another goal.
  const stale = await other("POST", `/api/pitches/${pitch.id}/games/${first.id}/goals`, { scorerId: scorer, expectLatest: true }, { raw: true });
  // Phone 2 also tries to start a game based on its stale view.
  const staleKick = await other("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: first.id }, { raw: true });
  const g = await recorder("GET", `/api/pitches/${pitch.id}/games`);
  const g1 = g.games.find((x) => x.id === first.id);
  state("R01 goal on the current game is accepted", 201, ok.status);
  state("R01 starting game 2 after game 1 → 201", 201, second.status);
  state("R01 stale goal → 409 with a Hebrew message", "409 stale_game", `${stale.status} ${stale.body?.code}`);
  state("R01 previous game's score unchanged by the stale goal", "1 goal", `${g1.team_a_goals + g1.team_b_goals} goal`);
  state("R01 stale kick-off → 409 game_started, no third game", "409 game_started · 2 games", `${staleKick.status} ${staleKick.body?.code} · ${g.games.length} games`);
  expect(stale.body?.error).toMatch(/[א-ת]/);
  // A deliberate backfill into the earlier game (classic app's older rows) is still allowed.
  const backfill = await other("POST", `/api/pitches/${pitch.id}/games/${first.id}/goals`, { scorerId: scorer, backfill: true }, { raw: true });
  state("R01 explicit backfill into an earlier game → 201", 201, backfill.status);
});

test("admins: a stale edit of the same field is refused; edits of different fields both land (N-B03)", async () => {
  const m = await round({ title: "R01 עריכה", date: "2027-04-04", teams: 2, size: 2 });
  const [a1, a2] = [await apiAs(W().admin.phone), await apiAs(W().admin2.phone)];
  const seen = (await bundle(m.id)).match; // both admins opened the form now
  // Admin 1 moves the round to another venue.
  await a1("PATCH", `/api/admin/matches/${m.id}`, { location: "אולם א", expect: { location: seen.location } });
  // Admin 2 changes the price — a different field — from the same old view.
  const price = await a2("PATCH", `/api/admin/matches/${m.id}`, { one_time_price: 44, expect: { one_time_price: String(seen.one_time_price) } }, { raw: true });
  // Admin 2 also tries to change the venue from the old view.
  const venue = await a2("PATCH", `/api/admin/matches/${m.id}`, { location: "אולם ב", expect: { location: seen.location } }, { raw: true });
  // Date guard round-trips the API's own date value without a false conflict.
  const date = await a2("PATCH", `/api/admin/matches/${m.id}`, { match_date: "2027-04-05", expect: { match_date: seen.match_date } }, { raw: true });
  const now = (await bundle(m.id)).match;
  state("R01 different fields from two admins both saved", "200 · אולם א · 44", `${price.status} · ${now.location} · ${now.one_time_price}`);
  state("R01 same field from a stale view → 409, first admin's value kept", "409 conflict · אולם א", `${venue.status} ${venue.body?.code} · ${now.location}`);
  state("R01 date edit with the API's own date as 'expect' → saved", "200", String(date.status));
  // Stage changes: a stale 'publish' after someone reverted is refused.
  const stage = await a2("PATCH", `/api/admin/matches/${m.id}`, { status: "teams_draft", expect: { status: "finished" } }, { raw: true });
  state("R01 stage change from a stale stage → 409", 409, stage.status);
});

test("UI: second admin's stale save shows a clear message and the screen refreshes", async ({ browser }) => {
  // The round both admins see on the admin screen is the active one.
  const ctxs = await Promise.all([1, 2].map(() => browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" })));
  const [A, B] = await Promise.all(ctxs.map((c) => c.newPage()));
  const { adminHome, sheet, toast } = await import("./h.js");
  await round({ title: "R01 שני מנהלים", date: "2027-06-06", teams: 2, size: 2 }); // latest date → the active round
  await adminHome(A, W().admin); await adminHome(B, W().admin2);
  await A.getByRole("button", { name: "עריכת מחזור" }).click();
  await B.getByRole("button", { name: "עריכת מחזור" }).click();
  await sheet(A).getByLabel("מיקום").fill("מגרש R01-A");
  await sheet(A).getByRole("button", { name: "שמירה" }).click();
  await toast(A, "המחזור עודכן");
  await sheet(B).getByLabel("מיקום").fill("מגרש R01-B");
  await sheet(B).getByRole("button", { name: "שמירה" }).click();
  await expect(B.locator(".toast", { hasText: "מנהל אחר עדכן" })).toBeVisible();
  const saved = (await (await adminApi())("GET", "/api/admin")).activeMatch.match.location;
  state("R01 UI: the second admin's stale venue edit doesn't overwrite the first", "מגרש R01-A", saved);
  for (const c of ctxs) await c.close();
});
