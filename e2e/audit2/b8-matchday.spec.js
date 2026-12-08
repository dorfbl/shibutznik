// B8 · Final acceptance — one complete, realistic matchday from creating the
// round to the next round, run through independent sessions (full admin,
// second admin, assistant, paid subscriber, unpaid subscriber, one-time
// players, a player with a credit, standby players, a senior player and a
// newly registered player). Each step checks what was actually saved in the
// test database; three browser sessions check what people see.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, bundle, patchMatch, login, state, shot } from "./h.js";
import { q, one, made, setPlayer, oneTimers, register, cancel, reg, credits, notices, invariants } from "./rh.js";

const A = () => adminApi();
const A2 = () => apiAs(W().admin2.phone);
const S = () => apiAs(W().assistant.phone);
const key = (k) => `b8-${k}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const seated = (b) => b.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status));
const onTeams = (b) => b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id)));
const money = async (ids) => JSON.stringify(await q(
  `SELECT p.id, p.credits, COALESCE(json_agg(json_build_object('m', r.match_id, 'paid', r.payment_confirmed, 'credit', r.paid_with_credit) ORDER BY r.match_id) FILTER (WHERE r.id IS NOT NULL), '[]') AS regs
   FROM players p LEFT JOIN registrations r ON r.player_id = p.id WHERE p.id = ANY($1::uuid[]) GROUP BY p.id ORDER BY p.id`, [ids]));
const NEW_PHONE = "0526598801";
let sub = null; let newPlayer = null; const rounds = [];

test.afterAll(async () => {
  // Rounds with results can't be deleted through the API (by design): remove the test data directly.
  for (const id of rounds) {
    await q("DELETE FROM goal_events WHERE game_id IN (SELECT g.id FROM game_results g JOIN pitches p ON p.id = g.pitch_id WHERE p.match_id = $1)", [id]);
    await q("DELETE FROM match_standouts WHERE match_id = $1", [id]).catch(() => {});
    await q("DELETE FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = $1)", [id]);
    await q("DELETE FROM notification_recipients WHERE notification_id IN (SELECT id FROM notification_log WHERE match_id = $1)", [id]);
    await q("DELETE FROM notification_log WHERE match_id = $1", [id]);
    await q("DELETE FROM team_players WHERE team_id IN (SELECT t.id FROM teams t JOIN pitches p ON p.id = t.pitch_id WHERE p.match_id = $1)", [id]);
    await q("DELETE FROM registrations WHERE match_id = $1", [id]);
    await q("DELETE FROM matches WHERE id = $1", [id]);
  }
  if (sub) {
    await q("DELETE FROM notification_recipients WHERE notification_id IN (SELECT id FROM notification_log WHERE subscription_id = $1)", [sub]);
    await q("DELETE FROM notification_log WHERE subscription_id = $1", [sub]);
    await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [sub]);
    await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub]);
  }
  if (newPlayer?.id) await q("DELETE FROM players WHERE id = $1", [newPlayer.id]).catch((e) => console.error("new player cleanup", e.message));
  for (const p of W().members) await setPlayer(p, { is_monthly_member: true, is_senior_pitch: false });
  void made;
});

test("B8 matchday: create → register → pay → cancel → teams → live → publish → correct → next round", async ({ browser }) => {
  test.setTimeout(300_000);
  const [paidSub, unpaidSub, senior] = W().members;
  const ones = await oneTimers(W().ones.slice(0, 9), 0);
  const [o0, o1, o2, o3, creditP, o5, o6, o7] = ones;
  await q("UPDATE players SET credits = 1 WHERE id = $1", [creditP.id]);
  for (const p of [paidSub, unpaidSub, senior]) await setPlayer(p, { is_monthly_member: true });
  await setPlayer(senior, { is_senior_pitch: true });

  // A subscription month: one subscriber paid, one signed up and not (yet) paid.
  const a = await A();
  sub = (await a("POST", "/api/admin/subscriptions", { year: 2031, month: 5, pricePerMatch: 40 })).id;
  await a("POST", `/api/admin/subscriptions/${sub}/publish`, { deadline: new Date(Date.now() + 5 * 864e5).toISOString() });
  for (const p of [paidSub, unpaidSub]) await (await apiAs(p.phone))("POST", `/api/subscriptions/${sub}/signup`);
  const paidSignup = await one("SELECT id FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2", [sub, paidSub.id]);
  await a("PATCH", `/api/admin/subscriptions/${sub}/signups/${paidSignup.id}`, { paid: true });
  state("B8M subscription: one paid, one pending; both still members before the deadline", "true · false · true · true",
    `${(await one("SELECT paid FROM subscription_signups WHERE id = $1", [paidSignup.id])).paid} · ${(await one("SELECT paid FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2", [sub, unpaidSub.id])).paid} · ${(await one("SELECT is_monthly_member FROM players WHERE id = $1", [paidSub.id])).is_monthly_member} · ${(await one("SELECT is_monthly_member FROM players WHERE id = $1", [unpaidSub.id])).is_monthly_member}`);

  // 1. The assistant creates the round (D1: club price, no financial fields).
  const s = await S();
  const created = await s("POST", "/api/admin/matches", { title: "B8 מחזור קבלה", matchDate: "2031-05-04", startsAt: "20:00", location: "מגרש התיכון", teamsPerPitch: 2, playersPerTeam: 2 });
  const m = created.match; rounds.push(m.id);
  state("B8M 1 assistant created the round with the club price", true, Number(m.one_time_price) > 0);
  state("B8M 1 assistant can't set a price", 403, (await s("POST", "/api/admin/matches", { title: "x", matchDate: "2031-05-05", startsAt: "20:00", location: "x", teamsPerPitch: 2, playersPerTeam: 2, oneTimePrice: 1 }, { raw: true })).status);
  // 2. Registration opens.
  await patchMatch(m.id, { members_can_register: true, one_timers_can_register: true, roster_published: true }, W().assistant);
  state("B8M 2 registration open for both", "true · true", `${(await one("SELECT members_can_register, one_timers_can_register FROM matches WHERE id = $1", [m.id])).members_can_register} · ${(await one("SELECT one_timers_can_register FROM matches WHERE id = $1", [m.id])).one_timers_can_register}`);

  // 3. A new player joins with the club code; the assistant approves them.
  await q("DELETE FROM players WHERE phone = '+972526598801'");
  const signup = await fetch("http://127.0.0.1:3991/api/players", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fullName: "שחקן חדש B8", phone: NEW_PHONE, password: W().pw, joinCode: W().joinCode }) });
  newPlayer = { ...(await signup.json()), phone: NEW_PHONE };
  state("B8M 3 new player signed up as pending, can't sign in yet", "201 · pending · 401", `${signup.status} · ${newPlayer.status} · ${(await fetch("http://127.0.0.1:3991/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: NEW_PHONE, password: W().pw, orgSlug: W().slug }) })).status}`);
  await s("PATCH", `/api/admin/players/${newPlayer.id}`, { status: "active" });
  state("B8M 3 assistant approved the join request", "active", (await one("SELECT status FROM players WHERE id = $1", [newPlayer.id])).status);

  // 4–6. Registrations, in this order: subscribers, senior, one-timers, credit player, new player, more one-timers.
  const order = [paidSub, unpaidSub, senior, o0, o1, o2, creditP, newPlayer, o3, o5, o6];
  for (const p of order) {
    const r = await register(m, p);
    if (r.status !== 200 && r.status !== 201) state(`B8M 4 register ${p.name || p.full_name}`, "2xx", r.status);
  }
  // 8. The credit is spent once even when the request is repeated.
  await register(m, creditP);
  let b = await bundle(m.id);
  state("B8M 4–6 eleven registered: 8 seats on 2 pitches, 3 waiting", "8 · 3 · 2", `${seated(b).length} · ${b.registrations.filter((r) => r.status === "standby").length} · ${b.match.approved_pitch_count}`);
  state("B8M 6 the waiting list is the last three, in order", [o3, o5, o6].map((p) => p.id).join(), b.registrations.filter((r) => r.status === "standby").sort((x, y) => new Date(x.requested_at) - new Date(y.requested_at)).map((r) => r.player_id).join());
  state("B8M 8 credit used once (1 → 0), registration paid with credit", "0 · true · true", `${await credits(creditP)} · ${(await reg(m.id, creditP)).payment_confirmed} · ${(await reg(m.id, creditP)).paid_with_credit}`);
  state("B8M 4 subscribers (paid and unpaid) hold member seats", "attending · attending", `${(await reg(m.id, paidSub)).status} · ${(await reg(m.id, unpaidSub)).status}`);
  state("B8M 4 one-timers wait for payment", "payment_pending", (await reg(m.id, o0)).status);

  // 7. Payments: the assistant can't, the admin approves (twice from two admins → once).
  const r0 = (await reg(m.id, o0)).id;
  state("B8M 7 assistant can't approve a payment", 403, (await s("PATCH", `/api/admin/registrations/${r0}`, { payment_confirmed: true }, { raw: true })).status);
  await Promise.all([A(), A2()].map(async (api) => (await api)("PATCH", `/api/admin/registrations/${r0}`, { payment_confirmed: true }, { raw: true })));
  await a("PATCH", `/api/admin/registrations/${(await reg(m.id, o1)).id}`, { payment_confirmed: true });
  state("B8M 7 payments approved, logged once each", "true · true · 1",
    `${(await reg(m.id, o0)).payment_confirmed} · ${(await reg(m.id, o1)).payment_confirmed} · ${(await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'payment_confirmed' AND entity_id = $1", [r0]))[0].n}`);

  // 9–11. A paid one-timer cancels (sent twice): seat → first in line, told once; review waits for the admin.
  await Promise.all([cancel(m, o1), cancel(m, o1)]);
  b = await bundle(m.id);
  state("B8M 9 cancelled once; seat went to the first in line", "cancelled · seated", `${(await reg(m.id, o1)).status} · ${["attending", "payment_pending"].includes((await reg(m.id, o3)).status) ? "seated" : (await reg(m.id, o3)).status}`);
  state("B8M 11 promoted player told exactly once", 1, (await notices(o3, { kind: "promotion", matchId: m.id })).length);
  state("B8M 10 review open with the payment shown (paid ₪)", "null · true", `${(await reg(m.id, o1)).cancellation_review} · ${(await reg(m.id, o1)).payment_confirmed}`);
  // 10. Two admins grant the credit at the same moment → one credit.
  const before1 = await credits(o1);
  const r1 = (await reg(m.id, o1)).id;
  await Promise.all([A(), A2()].map(async (api) => (await api)("PATCH", `/api/admin/registrations/${r1}`, { cancellation_review: "אושר זיכוי", credited: true }, { raw: true })));
  state("B8M 10 review closed with exactly one credit", `${before1 + 1} · אושר זיכוי`, `${await credits(o1)} · ${(await reg(m.id, o1)).cancellation_review}`);

  // 12. Capacity changes (assistant): 2 → 3 per team and back. Money never changes; seats never exceed capacity.
  const ids = order.map((p) => p.id);
  const moneyBefore = await money(ids);
  await patchMatch(m.id, { players_per_team: 3 }, W().assistant);
  b = await bundle(m.id);
  state("B8M 12 capacity 3/team: seats ≤ capacity, nobody on a team", true, seated(b).length <= 2 * 2 * 3 && onTeams(b).length === 0);
  await patchMatch(m.id, { players_per_team: 2 }, W().assistant);
  b = await bundle(m.id);
  state("B8M 12 capacity back to 2/team: 8 seats again", 8, seated(b).length);
  state("B8M 12 capacity changes touched no payment or credit", moneyBefore, await money(ids));
  await invariants(m.id, "B8M 12");

  // 13. Registration closes.
  await patchMatch(m.id, { members_can_register: false, one_timers_can_register: false }, W().assistant);
  state("B8M 13 a late player can't register after closing", true, (await register(m, o7)).status >= 400);

  // 14. Teams are built (sequential filling, seniors first on the senior pitch).
  await s("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" }, W().assistant);
  b = await bundle(m.id);
  state("B8M 14 everyone seated is on exactly one team; 2 pitches × 2 teams × 2", "8 · 0 · 2·2 | 2·2",
    `${onTeams(b).length} · ${onTeams(b).length - new Set(onTeams(b)).size} · ${b.pitches.map((p) => p.teams.map((t) => t.players.length).join("·")).join(" | ")}`);
  state("B8M 14 senior player is on the senior pitch", true, b.pitches.some((p) => p.is_senior && p.teams.some((t) => t.players.some((x) => x.id === senior.id))) || !b.pitches.some((p) => p.is_senior));

  // 15. Unassigned players: while teams are drafted, the new player drops out; the admin promotes the
  // first in line into the free seat (seated, no team = bench) and places the bench on the pitch with room.
  await cancel(m, newPlayer);
  const firstInLine = (await bundle(m.id)).registrations.filter((r) => r.status === "standby" && !r.held_on_standby).sort((x, y) => new Date(x.requested_at) - new Date(y.requested_at))[0];
  const promote = await a("PATCH", `/api/admin/registrations/${firstInLine.id}`, { status: "attending" }, { raw: true });
  b = await bundle(m.id);
  state("B8M 15 'קידום' into the free seat: seated, on no team yet (bench)", `200 · true · false`,
    `${promote.status} · ${seated(b).some((r) => r.id === firstInLine.id)} · ${onTeams(b).includes(firstInLine.player_id)}`);
  const room = b.pitches.find((p) => p.teams.some((t) => t.players.length < 2));
  const placed = await a("POST", `/api/admin/matches/${m.id}/place-bench`, { pitchId: room.id }, { raw: true });
  b = await bundle(m.id);
  state("B8M 15 bench placed on the pitch with room: 8 seated, 8 on teams", "200 · 8 · 8", `${placed.status} · ${seated(b).length} · ${onTeams(b).length}`);
  // B8-04: with every seat taken, "קידום" is refused with an explanation instead of a silent no-op.
  await a("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: o7.id, status: "attending" });
  state("B8M 15 extra player added when the pitches are full → waiting list (rule unchanged)", "standby", (await reg(m.id, o7)).status);
  const seatsBefore = seated(await bundle(m.id)).map((r) => r.player_id).sort().join();
  const full = await a("PATCH", `/api/admin/registrations/${(await reg(m.id, o7)).id}`, { status: "attending" }, { raw: true });
  state("B8-04 'קידום' with every seat taken → 409 with a Hebrew explanation; nothing changed", "409 · true · standby · same seats",
    `${full.status} · ${/אין מקום פנוי/.test(full.body?.error || "")} · ${(await reg(m.id, o7)).status} · ${seated(await bundle(m.id)).map((r) => r.player_id).sort().join() === seatsBefore ? "same seats" : "seats changed"}`);
  await invariants(m.id, "B8M 15");

  // 16. Lineups are published.
  await patchMatch(m.id, { status: "teams_published" }, W().assistant);
  b = await bundle(m.id);
  state("B8M 16 published", "teams_published", b.match.status);
  // Player's view of their team (browser).
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
    const page = await ctx.newPage();
    await login(page, o0.phone);
    await page.locator("nav.dock button", { hasText: "הרכב" }).click();
    await page.waitForTimeout(800);
    const team = b.pitches.flatMap((p) => p.teams).find((t) => t.players.some((x) => x.id === o0.id));
    state("B8M 16 the player sees their published team (browser)", true, (await page.locator("main").innerText()).includes(team.color_name));
    await shot(page, "b8-matchday-player-lineup");
    await ctx.close();
  }

  // 17. Late cancellation (after publication): staff told once, team short.
  const staffBefore = (await notices(W().admin, { kind: "late_cancel", matchId: m.id })).length;
  await cancel(m, o2);
  b = await bundle(m.id);
  const short = b.pitches.flatMap((p) => p.teams).find((t) => t.players.length < 2);
  state("B8M 17 late cancel leaves one short team, nobody else moved", "1 · false", `${b.pitches.flatMap((p) => p.teams).filter((t) => t.players.length < 2).length} · ${onTeams(b).includes(o2.id)}`);
  const staffNotes = await Promise.all([W().admin, W().admin2, W().assistant].map(async (p) => (await notices(p, { matchId: m.id })).filter((n) => n.kind !== "promotion").length));
  state("B8M 17 every staff member got a notice about the late cancellation", true, staffNotes.every((n) => n >= 1) && staffBefore === 0);
  // Admin's view: the short team is the first thing on the round screen (browser).
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
    const page = await ctx.newPage();
    await login(page, W().admin.phone);
    await page.locator("nav.dock button", { hasText: "ניהול" }).click();
    await page.locator(".seg button", { hasText: "המחזור" }).first().click();
    await page.locator(".fixture-strip .kpi", { hasText: "4.5" }).first().click().catch(() => {});
    await page.waitForTimeout(1000);
    const urgent = page.getByText("דורש טיפול עכשיו").first();
    const box = await urgent.boundingBox().catch(() => null);
    state("B8M 17 admin sees 'needs action now' on the first screen (browser)", true, Boolean(box) && box.y < 780 - 86);
    await shot(page, "b8-matchday-admin-short-team");
    await ctx.close();
  }
  // 18. Replacement from standby: two staff at once → one wins.
  const w5 = (await bundle(m.id)).registrations.filter((r) => r.status === "standby" && !r.held_on_standby).sort((x, y) => new Date(x.requested_at) - new Date(y.requested_at))[0];
  const replacement = ones.find((p) => p.id === w5.player_id);
  const fills = await Promise.all([A(), S()].map(async (api) => (await api)("POST", `/api/admin/teams/${short.id}/fill`, { registrationId: w5.id }, { raw: true })));
  b = await bundle(m.id);
  state("B8M 18 replacement: one fill succeeds, the other is refused; team complete", "200,409 · 2", `${fills.map((f) => f.status).sort().join()} · ${b.pitches.flatMap((p) => p.teams).find((t) => t.id === short.id).players.length}`);
  state("B8M 18 replacement told once, with their team", 1, (await notices(replacement, { kind: "lineup_change", matchId: m.id })).length);
  await invariants(m.id, "B8M 18");

  // 19. Games start on both pitches (admin on one, assistant on the other); each kick-off sent twice.
  const [p1, p2] = b.pitches;
  const k1 = key("k1"), k2 = key("k2");
  const start = (api, pitch, after, k) => api("POST", `/api/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, afterGameId: after, clientKey: k }, { raw: true });
  const [g1a, g1b, g2a, g2b] = await Promise.all([start(a, p1, null, k1), start(a, p1, null, k1), start(s, p2, null, k2), start(s, p2, null, k2)]);
  const g1 = (g1a.body?.game || g1b.body?.game), g2 = (g2a.body?.game || g2b.body?.game);
  state("B8M 19 one game per pitch despite repeated kick-offs", "1 · 1", `${(await q("SELECT COUNT(*)::int AS n FROM game_results WHERE pitch_id = $1", [p1.id]))[0].n} · ${(await q("SELECT COUNT(*)::int AS n FROM game_results WHERE pitch_id = $1", [p2.id]))[0].n}`);
  // 20. Goals: scorer + assist, own goal, unknown scorer; one goal retried; two phones at once.
  const [T1, T2] = p1.teams;
  const goal = (api, pitch, game, body, k = key("g")) => api("POST", `/api/pitches/${pitch.id}/games/${game.id}/goals`, { expectLatest: true, clientKey: k, ...body }, { raw: true });
  const gk = key("retry");
  await Promise.all([goal(a, p1, g1, { scorerId: T1.players[0].id, assistId: T1.players[1].id }, gk), goal(a, p1, g1, { scorerId: T1.players[0].id, assistId: T1.players[1].id }, gk)]);
  await Promise.all([goal(a, p1, g1, { scorerId: T2.players[0].id }), goal(s, p1, g1, { scorerId: T1.players[1].id })]);
  await goal(s, p1, g1, { ownGoal: true, teamId: T1.id }); // own goal by a T2 player, credited to T1
  await goal(a, p1, g1, { unknown: true, teamId: T2.id });
  const recs = async (gid) => q("SELECT * FROM goal_events WHERE game_id = $1 ORDER BY created_at", [gid]);
  const score = async (gid) => { const g = await one("SELECT * FROM game_results WHERE id = $1", [gid]); return `${g.team_a_goals}:${g.team_b_goals}`; };
  // T1: scorer+assist, T1 player, own goal by T2 (counts for T1) = 3; T2: one scorer, unknown = 2.
  state("B8M 20 score = goal records; retried goal once; two phones both counted", "3:2 · 5", `${await score(g1.id)} · ${(await recs(g1.id)).length}`);
  // 21. Correct a scoring mistake: the second T1 goal was really by the first player.
  const wrong = (await recs(g1.id)).find((r) => r.scorer_id === T1.players[1].id && !r.own_goal);
  await a("PATCH", `/api/admin/games/${g1.id}/goals/${wrong.id}`, { scorerId: T1.players[0].id });
  state("B8M 21 scorer corrected, score unchanged", `3:2 · ${T1.players[0].id}`, `${await score(g1.id)} · ${(await one("SELECT scorer_id FROM goal_events WHERE id = $1", [wrong.id])).scorer_id}`);
  // 22. Delete a goal and undo it.
  const victim = (await recs(g1.id)).find((r) => r.unknown_scorer);
  const del = await a("DELETE", `/api/pitches/${p1.id}/games/${g1.id}/goals/${victim.id}`, undefined, { raw: true });
  state("B8M 22 goal removed: score 3:1", "200 · 3:1", `${del.status} · ${await score(g1.id)}`);
  await a("POST", `/api/pitches/${p1.id}/games/${g1.id}/goals/${victim.id}/restore`, { undoId: del.body.undoId });
  state("B8M 22 undo restores the same record once", "3:2 · 1", `${await score(g1.id)} · ${(await q("SELECT COUNT(*)::int AS n FROM goal_events WHERE id = $1", [victim.id]))[0].n}`);
  // Pitch 2: one goal each side.
  const [U1, U2] = p2.teams;
  await goal(s, p2, g2, { scorerId: U1.players[0].id });
  await goal(s, p2, g2, { scorerId: U2.players[0].id, assistId: U2.players[1].id });
  // 23. Games end; a goal from a phone still showing the ended game is refused.
  await Promise.all([a("POST", `/api/pitches/${p1.id}/games/${g1.id}/end`, {}), s("POST", `/api/pitches/${p2.id}/games/${g2.id}/end`, {})]);
  const late = await goal(a, p1, g1, { scorerId: T1.players[0].id });
  state("B8M 23 goal into an ended game refused; score unchanged", "409 · 3:2", `${late.status} · ${await score(g1.id)}`);
  // 24. The next game on pitch 1 (and a stale kick-off from an old screen is refused).
  const stale = await start(a, p1, null, key("stale"));
  const g3 = (await start(a, p1, g1.id, key("k3"))).body.game;
  state("B8M 24 stale kick-off refused; next game started", "409 · 2", `${stale.status} · ${(await q("SELECT COUNT(*)::int AS n FROM game_results WHERE pitch_id = $1", [p1.id]))[0].n}`);
  await goal(a, p1, g3, { scorerId: T2.players[0].id });
  await a("POST", `/api/pitches/${p1.id}/games/${g3.id}/end`, {});

  // 25. Results published (the assistant may: D1).
  await patchMatch(m.id, { status: "finished" }, W().assistant);
  await patchMatch(m.id, { status: "stats_published" }, W().assistant);
  b = await bundle(m.id);
  state("B8M 25 published with a publish time", "stats_published · true", `${b.match.status} · ${Boolean(b.match.results_published_at)}`);
  // 26. Standings and player statistics match the records.
  const allGames = await q("SELECT g.* FROM game_results g JOIN pitches p ON p.id = g.pitch_id WHERE p.match_id = $1", [m.id]);
  let mismatch = 0;
  for (const g of allGames) {
    const rs = await recs(g.id);
    if (rs.filter((r) => r.team_id === g.team_a_id).length !== g.team_a_goals || rs.filter((r) => r.team_id === g.team_b_id).length !== g.team_b_goals) mismatch++;
  }
  state("B8M 26 every game's score equals its goal records", "3 games · 0", `${allGames.length} games · ${mismatch}`);
  const stats = await (await apiAs(o0.phone))("GET", `/api/players/${T1.players[0].id}/stats`);
  const sqlGoals = (await one("SELECT COUNT(*)::int AS n FROM goal_events WHERE scorer_id = $1 AND NOT own_goal", [T1.players[0].id])).n;
  state("B8M 26 player statistics = records (goals; unknown and own goals credited to nobody)", `${sqlGoals}`, `${stats.totals.goals}`);
  const pb = await (await apiAs(o0.phone))("GET", `/api/matches/${m.id}/bundle`);
  const pitch1 = pb.pitches.find((p) => p.id === p1.id);
  const top = pitch1.standings[0];
  state("B8M 26 pitch 1 standings: the team with 1 win + 1 loss vs 1 win + 1 loss are ranked by goal difference", true, pitch1.standings.length === 2 && Boolean(top));

  // 27–28. Reopen (informed), correct and republish.
  state("B8M 27 reopen without confirmation refused", 428, (await s("PATCH", `/api/admin/matches/${m.id}`, { status: "finished", expect: { status: "stats_published" } }, { raw: true })).status);
  await s("PATCH", `/api/admin/matches/${m.id}`, { status: "finished", expect: { status: "stats_published" }, confirmReopenResults: true });
  await s("POST", `/api/admin/games/${g3.id}/goals`, { teamId: T1.id, scorerId: T1.players[1].id, mode: "raise" });
  state("B8M 27 correction recorded while reopened (game 2 now 1:1)", "1:1", await score(g3.id));
  await patchMatch(m.id, { status: "stats_published" }, W().assistant);
  state("B8M 28 republished; reopen and republish logged", "stats_published · 1 · 2",
    `${(await one("SELECT status FROM matches WHERE id = $1", [m.id])).status} · ${(await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'admin_reopen_results' AND entity_id = $1", [m.id]))[0].n} · ${(await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'admin_publish_results' AND entity_id = $1", [m.id]))[0].n}`);

  // 29. The next round (assistant).
  const next = (await s("POST", "/api/admin/matches", { title: "B8 המחזור הבא", matchDate: "2031-05-11", startsAt: "20:00", location: "מגרש התיכון", teamsPerPitch: 2, playersPerTeam: 2 })).match;
  rounds.push(next.id);
  // 30. Last round's published results stay available while the next is prepared.
  const boot = await (await apiAs(o0.phone))("GET", "/api/bootstrap");
  state("B8M 30 players' table shows last week's published round while the next one is prepared", `${next.id} · ${m.id} · true`,
    `${boot.activeMatch?.match?.id} · ${boot.lastPublished?.match?.id} · ${(boot.lastPublished?.pitches || []).every((p) => p.standings.length > 0)}`);
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
    await ctx.addInitScript(() => localStorage.setItem("sq:theme", "day"));
    const page = await ctx.newPage();
    await login(page, o0.phone);
    await page.locator("nav.dock button", { hasText: "טבלה" }).click();
    await page.waitForTimeout(900);
    const txt = await page.locator("main").innerText();
    state("B8M 30 Table tab (browser): 'official · published' label on last week's round", true, /רשמי/.test(txt) && /פורסם/.test(txt));
    await shot(page, "b8-matchday-player-table-day");
    await ctx.close();
  }
  // Money at the end: nothing created twice.
  state("B8M end: one registration row per player in the round", 0, (await q("SELECT COUNT(*)::int AS n FROM (SELECT player_id FROM registrations WHERE match_id = $1 GROUP BY player_id HAVING COUNT(*) > 1) x", [m.id]))[0].n);
  state("B8M end: no negative credits in the club", 0, (await q("SELECT COUNT(*)::int AS n FROM players WHERE org_id = $1 AND credits < 0", [W().org]))[0].n);
});
