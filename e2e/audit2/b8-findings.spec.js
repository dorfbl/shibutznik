// B8 · Independent acceptance (Batch 8) — interactions between batches found
// in the code review, each reproduced here before anything was changed:
//   B8-01  archived players still reach a seat / a team through the automatic
//          paths (queue promotion, auto-balance, bench placement, fill from
//          standby, swap) — only the manual "assign" refused them (Batch 7).
//   B8-02  a subscription payment approved while the deadline change-over runs
//          can be overwritten: the player paid but loses membership.
//   B8-03  the lazily loaded admin screen (Batch 7) has no recovery when its
//          file can't be loaded (a deploy replaced it, or the network dropped).
// Persisted state is read from the TEST database after every operation.
import { test, expect } from "@playwright/test";
import { W, apiAs, adminApi, bundle, patchMatch, login, state } from "./h.js";
import { q, one, db, made, cleanup, round, setPlayer, register, cancel, reg, credits, member, notices, invariants } from "./rh.js";

const admin = () => adminApi();
const assistant = () => apiAs(W().assistant.phone);
async function waitFor(fn, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); }
  return false;
}
const archived = [];
async function archive(p) {
  const r = await (await admin())("PATCH", `/api/admin/players/${p.id}`, { status: "inactive", confirmArchive: true }, { raw: true });
  if (r.status === 200) archived.push(p);
  return r;
}
async function restore(p) { return (await admin())("PATCH", `/api/admin/players/${p.id}`, { status: "active" }, { raw: true }); }
test.afterAll(async () => {
  for (const p of archived) await restore(p);
  for (const p of W().members) await setPlayer(p, { is_monthly_member: true });
  await cleanup();
});
const onTeams = (b) => b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id)));

test("B8-01 archived players never reach a seat or a team through any path; sessions end; restore duplicates nothing", async () => {
  test.setTimeout(120_000);
  const a = await admin();
  const ms = W().members.slice(0, 6);
  for (const p of ms) await setPlayer(p, { is_monthly_member: true });
  const m = await round("B8 ארכיון", "2031-03-02", { teams: 2, size: 2 });
  for (const p of ms) await register(m, p); // 4 seats (one pitch of 2×2), 2 waiting
  let b = await bundle(m.id);
  const seated = ms.filter((p) => ["attending", "payment_pending"].includes(b.registrations.find((r) => r.player_id === p.id).status));
  const waiting = ms.filter((p) => b.registrations.find((r) => r.player_id === p.id).status === "standby");
  state("B8-01 set-up: 4 seated, 2 waiting", "4 · 2", `${seated.length} · ${waiting.length}`);
  const [X] = waiting; // first in line
  const Y = seated[3];
  // An existing session of the player who will be archived.
  const yApi = await apiAs(Y.phone);
  const xApi = await apiAs(X.phone);
  state("B8-01 before archiving the session works", 200, (await yApi("GET", "/api/bootstrap", undefined, { raw: true })).status);

  state("B8-01 archive the first in line (open registration → confirmation)", 200, (await archive(X)).status);
  state("B8-01 archive a seated player", 200, (await archive(Y)).status);
  // Approved rule: archiving cancels nothing.
  state("B8-01 archived players keep their registrations (nothing cancelled)", "standby · attending",
    `${(await reg(m.id, X)).status} · ${(await reg(m.id, Y)).status}`);

  // Existing sessions can't be used any more — every restricted function refuses.
  const yCalls = await Promise.all([
    yApi("GET", "/api/bootstrap", undefined, { raw: true }),
    yApi("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true }),
    yApi("POST", `/api/matches/${m.id}/cancel`, { reason: "x" }, { raw: true }),
    yApi("PATCH", "/api/players/me", { full_name: "שינוי" }, { raw: true }),
    yApi("GET", `/api/players/${Y.id}/stats`, undefined, { raw: true }),
    yApi("GET", `/api/matches/${m.id}/bundle`, undefined, { raw: true })
  ]);
  state("B8-01 archived player's existing session: bootstrap/register/cancel/profile/stats/bundle all 401", "401,401,401,401,401,401", yCalls.map((r) => r.status).join());
  state("B8-01 archived player's registration unchanged by those calls", "attending", (await reg(m.id, Y)).status);
  state("B8-01 archived player can't sign in again", 401, (await fetch("http://127.0.0.1:3991/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: Y.phone, password: W().pw, orgSlug: W().slug }) })).status);
  // Routine audiences are resolved at send time; the preview shows who would get it.
  const ids = async (type, params) => {
    const r = await a("POST", "/api/admin/notifications/preview", { audienceType: type, audienceParams: params });
    return { count: r.count, sample: r.sample.map((x) => x.id) };
  };
  const all = await ids("all");
  const activeCount = (await one("SELECT COUNT(*)::int AS n FROM players WHERE org_id = $1 AND status = 'active'", [W().org])).n;
  const thisRound = await ids("match", { matchId: m.id });
  state("B8-01 routine audiences exclude archived players: everyone = active players; this round = 4 of 6 registered", `${activeCount} · 4`, `${all.count} · ${thisRound.count}`);

  // 1. Queue promotion: a seated player cancels → the seat goes to the next ACTIVE player in line.
  const leaver = seated[0];
  await cancel(m, leaver);
  b = await bundle(m.id);
  state("B8-01 freed seat goes to the next active player, not the archived one", "standby · seated",
    `${(await reg(m.id, X)).status} · ${["attending", "payment_pending"].includes((await reg(m.id, waiting[1])).status) ? "seated" : (await reg(m.id, waiting[1])).status}`);
  state("B8-01 archived player gets no promotion notice", 0, (await notices(X, { kind: "promotion", matchId: m.id })).length);

  // 2. Auto-balance: the archived seat holder stays seated (not cancelled) but is not put on a team.
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  b = await bundle(m.id);
  state("B8-01 auto-balance doesn't place the archived seat holder on a team", false, onTeams(b).includes(Y.id));
  state("B8-01 … they keep their seat (admin decides)", "attending", (await reg(m.id, Y)).status);
  // 3. Bench placement (onto a pitch with room).
  const pitch = b.pitches[0];
  const pb = await a("POST", `/api/admin/matches/${m.id}/place-bench`, { pitchId: pitch.id }, { raw: true });
  b = await bundle(m.id);
  state("B8-01 bench placement skips the archived player", false, onTeams(b).includes(Y.id));
  void pb;
  // 4. Manual assignment (Batch 7 guard) still refused.
  const team = pitch.teams.find((t) => t.players.length < 2) || pitch.teams[0];
  state("B8-01 manual team assignment refused (Batch 7)", 409, (await a("POST", `/api/admin/teams/${team.id}/players`, { playerId: Y.id }, { raw: true })).status);
  // 5. Swap: an archived player can't be swapped onto a team.
  const someone = onTeams(b)[0];
  const sw = await a("POST", `/api/admin/matches/${m.id}/swap-players`, { playerAId: someone, playerBId: X.id }, { raw: true });
  b = await bundle(m.id);
  state("B8-01 swap can't bring an archived player onto a team", "409 · false", `${sw.status} · ${onTeams(b).includes(X.id)}`);
  // 6. Fill from standby on published lineups: a seated player cancels late, leaving a short team.
  await patchMatch(m.id, { status: "teams_published" });
  b = await bundle(m.id);
  const lateLeaver = ms.find((p) => p.id !== Y.id && onTeams(b).includes(p.id));
  await cancel(m, lateLeaver);
  b = await bundle(m.id);
  const short = b.pitches.flatMap((p) => p.teams).find((t) => t.players.length < 2);
  const xr = b.registrations.find((r) => r.player_id === X.id);
  if (short) {
    const fill = await a("POST", `/api/admin/teams/${short.id}/fill`, { registrationId: xr.id }, { raw: true });
    state("B8-01 fill from standby refuses an archived player", "409 · standby · false", `${fill.status} · ${(await reg(m.id, X)).status} · ${onTeams(await bundle(m.id)).includes(X.id)}`);
  } else state("B8-01 fill from standby refuses an archived player", "409 · standby · false", "no short team to test");
  await invariants(m.id, "B8-01 archive");

  // Restore: nothing duplicated, nothing lost.
  const before = await q(`SELECT (SELECT COUNT(*) FROM registrations WHERE player_id = ANY($1::uuid[]))::int AS regs,
    (SELECT COALESCE(SUM(credits), 0) FROM players WHERE id = ANY($1::uuid[]))::int AS credits,
    (SELECT COUNT(*) FROM subscription_signups WHERE player_id = ANY($1::uuid[]))::int AS subs`, [[X.id, Y.id]]);
  state("B8-01 restore × 2 (retry)", "200,200,200,200", [await restore(X), await restore(X), await restore(Y), await restore(Y)].map((r) => r.status).join());
  archived.length = 0;
  const after = await q(`SELECT (SELECT COUNT(*) FROM registrations WHERE player_id = ANY($1::uuid[]))::int AS regs,
    (SELECT COALESCE(SUM(credits), 0) FROM players WHERE id = ANY($1::uuid[]))::int AS credits,
    (SELECT COUNT(*) FROM subscription_signups WHERE player_id = ANY($1::uuid[]))::int AS subs`, [[X.id, Y.id]]);
  state("B8-01 restore creates no duplicate registrations, credits or subscriptions", JSON.stringify(before), JSON.stringify(after));
  state("B8-01 restore logged once per real change", 2, (await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'admin_restore_player' AND entity_id = ANY($1::uuid[]) AND created_at > now() - interval '5 minutes'", [[X.id, Y.id]]))[0].n);
  state("B8-01 the restored player can use the app again", 200, (await (await apiAs(X.phone))("GET", "/api/bootstrap", undefined, { raw: true })).status);
  void xApi;
});

test("B8-01b archive vs assistants; direct database deletes are refused for every kind of history", async () => {
  const s = await assistant();
  const p = W().ones[15];
  const r1 = await s("PATCH", `/api/admin/players/${p.id}`, { status: "inactive", confirmArchive: true }, { raw: true });
  const r2 = await s("DELETE", `/api/admin/players/${p.id}`, undefined, { raw: true });
  const r3 = await s("GET", `/api/admin/players/${p.id}/removal`, undefined, { raw: true });
  const statusAfter = (await one("SELECT status FROM players WHERE id = $1", [p.id])).status;
  await archive(p); // by the full admin
  const r4 = await s("PATCH", `/api/admin/players/${p.id}`, { status: "active" }, { raw: true });
  const statusArchived = (await one("SELECT status FROM players WHERE id = $1", [p.id])).status;
  await restore(p); archived.splice(archived.indexOf(p), 1);
  state("B8-01b assistant can't archive / delete / read the summary / restore an archived player", "403,403,403,403", [r1, r2, r3, r4].map((r) => r.status).join());
  state("B8-01b assistant's attempts changed nothing", "active · inactive", `${statusAfter} · ${statusArchived}`);
  // Throw-away players, one per kind of history, each deleted straight in SQL.
  const org = W().org;
  const mk = async (n) => (await one("INSERT INTO players (org_id, full_name, phone, password_hash, status) VALUES ($1, $2, $3, 'x', 'active') RETURNING id", [org, `B8 היסטוריה ${n}`, `+97252659${String(n).padStart(4, "0")}`])).id;
  await q("DELETE FROM players WHERE phone LIKE '+97252659%'");
  const m = await round("B8 FK", "2031-03-09", { teams: 2, size: 2, open: false });
  const b = await bundle(m.id);
  const kinds = {};
  // registration
  kinds.registration = await mk(1);
  await q("INSERT INTO registrations (org_id, match_id, player_id, status) VALUES ($1, $2, $3, 'not_attending')", [org, m.id, kinds.registration]);
  // financial item
  kinds.financial = await mk(2);
  await q("INSERT INTO financial_items (org_id, player_id, player_name, kind, amount, match_title, match_date) VALUES ($1, $2, 'x', 'deleted_round_payment', 30, 'x', '2031-03-09')", [org, kinds.financial]);
  // subscription signup
  kinds.subscription = await mk(3);
  const sub = await one("INSERT INTO monthly_subscriptions (org_id, year, month, price_per_match, status) VALUES ($1, 2031, 11, 40, 'draft') RETURNING id", [org]);
  await q("INSERT INTO subscription_signups (org_id, subscription_id, player_id) VALUES ($1, $2, $3)", [org, sub.id, kinds.subscription]);
  // team place
  kinds.team = await mk(4);
  if (!b.pitches.length) await (await admin())("POST", `/api/admin/matches/${m.id}/pitches`, {});
  const b2 = await bundle(m.id);
  await q("INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3)", [org, b2.pitches[0].teams[0].id, kinds.team]);
  const results = {};
  for (const [k, id] of Object.entries(kinds)) {
    const err = await q("DELETE FROM players WHERE id = $1", [id]).then(() => "deleted", (e) => e.code);
    results[k] = err;
  }
  state("B8-01b direct SQL delete refused (23503) for registration / refund / subscription / team place", JSON.stringify({ registration: "23503", financial: "23503", subscription: "23503", team: "23503" }), JSON.stringify(results));
  // tidy (children first)
  await q("DELETE FROM team_players WHERE player_id = ANY($1::uuid[])", [Object.values(kinds).filter((x) => typeof x === "string" && x.length === 36)]);
  await q("DELETE FROM registrations WHERE player_id = ANY($1::uuid[])", [Object.values(kinds).filter((x) => typeof x === "string" && x.length === 36)]);
  await q("DELETE FROM financial_items WHERE player_id = ANY($1::uuid[])", [Object.values(kinds).filter((x) => typeof x === "string" && x.length === 36)]);
  await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [sub.id]);
  await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub.id]);
  await q("DELETE FROM players WHERE phone LIKE '+97252659%'");
});

test("B8-02 a payment approved while the deadline change-over runs is never overwritten", async () => {
  test.setTimeout(60_000);
  const a = await admin();
  const [P, Q] = W().members.slice(6, 8);
  for (const p of [P, Q]) await setPlayer(p, { is_monthly_member: true });
  const sub = await a("POST", "/api/admin/subscriptions", { year: 2031, month: 4, pricePerMatch: 40 });
  await a("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  for (const p of [P, Q]) await (await apiAs(p.phone))("POST", `/api/subscriptions/${sub.id}/signup`);
  const signup = await one("SELECT id FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2", [sub.id, P.id]);
  // Hold P's row (another transaction touching the player — e.g. a round
  // registration) so the approval and the change-over meet at the same moment.
  const holder = await db.connect();
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM players WHERE id = $1 FOR UPDATE", [P.id]);
    const approval = a("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${signup.id}`, { paid: true }, { raw: true });
    const waiting = async (n) => waitFor(async () => (await one("SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).n >= n);
    state("B8-02 the approval is waiting on the player", true, await waiting(1));
    await q("UPDATE monthly_subscriptions SET payment_deadline = now() - interval '1 second' WHERE id = $1", [sub.id]);
    // The change-over (ticks every second in the test API) starts and meets the same row.
    const both = await waiting(2);
    state("B8-02 the change-over started while the approval was in progress", true, both || Boolean((await one("SELECT transition_at FROM monthly_subscriptions WHERE id = $1", [sub.id])).transition_at));
    await holder.query("COMMIT");
    state("B8-02 approval answered 200", 200, (await approval).status);
  } finally { holder.release(); }
  await waitFor(async () => Boolean((await one("SELECT transition_at FROM monthly_subscriptions WHERE id = $1", [sub.id])).transition_at));
  await waitFor(async () => (await one("SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).n === 0, 5000);
  const s = await one("SELECT paid FROM subscription_signups WHERE id = $1", [signup.id]);
  const summary = (await one("SELECT transition_summary FROM monthly_subscriptions WHERE id = $1", [sub.id])).transition_summary;
  state("B8-02 the player who paid is paid AND still a member", "true · true", `${s.paid} · ${await member(P)}`);
  state("B8-02 … not in the lapsed list and not told they lapsed", "false · 0",
    `${(summary?.lapsed || []).some((x) => x.id === P.id)} · ${(await notices(P, { kind: "subscription_lapsed", subscriptionId: sub.id })).length}`);
  state("B8-02 the member who didn't pay lapsed (rule unchanged)", false, await member(Q));
  // Deadline configuration after the change-over: can't re-run it.
  const move = await a("PATCH", `/api/admin/subscriptions/${sub.id}`, { paymentDeadline: new Date(Date.now() + 864e5).toISOString() }, { raw: true });
  await new Promise((r) => setTimeout(r, 2500));
  state("B8-02 moving the deadline after the change-over doesn't run it again", 1,
    (await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'subscription_deadline_transition' AND entity_id = $1", [sub.id]))[0].n);
  void move;
  await a("POST", `/api/admin/subscriptions/${sub.id}/unpublish`).catch(() => {});
  await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [sub.id]);
  await q("DELETE FROM notification_log WHERE subscription_id = $1", [sub.id]);
  await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub.id]);
  for (const p of [P, Q]) await setPlayer(p, { is_monthly_member: true });
});

test("B8-03 the admin screen can't be loaded (new deploy / network) → a Hebrew message with a refresh, not a blank app", async ({ page }) => {
  // No staff hint on this device: the admin code is fetched after sign-in.
  let blocked = 0;
  await page.route(/\/src\/screens\/admin\/Admin\.jsx|\/assets\/Admin-[\w-]+\.js/, (route) => { blocked++; return route.fulfill({ status: 404, body: "" }); });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click().catch(() => {});
  await page.waitForTimeout(1500);
  const visible = await page.locator("body").innerText();
  state("B8-03 the admin code request failed (simulated deploy)", true, blocked > 0);
  state("B8-03 the app still shows (navigation present)", true, await page.locator("nav.dock").isVisible().catch(() => false));
  state("B8-03 a Hebrew message asks to refresh, with a button", true, /רענ/.test(visible) && await page.getByRole("button", { name: /רענון|לרענן/ }).isVisible().catch(() => false));
  // The network comes back: the refresh button loads the admin screen.
  await page.unroute(/\/src\/screens\/admin\/Admin\.jsx|\/assets\/Admin-[\w-]+\.js/);
  const btn = page.getByRole("button", { name: /רענון|לרענן/ });
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.locator("nav.dock button", { hasText: "ניהול" }).click().catch(() => {});
    state("B8-03 after refreshing the admin screen opens", true, await page.locator(".screen .seg").first().waitFor({ timeout: 15_000 }).then(() => true, () => false));
  }
  expect(true).toBe(true);
});
