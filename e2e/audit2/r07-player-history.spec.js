// R07 · Batch 7 data integrity (decision of 2026-12-08): removing a player
// from the club never changes historical results, goal records, standings,
// statistics or financial records. A player with history is archived
// (status 'inactive'), never deleted; archiving cancels and settles nothing
// by itself, needs the full admin, and is reversible. The database refuses a
// delete that would erase history (migration 024).
// Persisted state is read from the TEST database before and after.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, bundle, patchMatch, login, state } from "./h.js";
import { q, one, cleanup, round, oneTimers, register, made } from "./rh.js";

// Rounds with results can't be deleted (D10): remove the test's games first.
test.afterAll(async () => {
  if (made.length) {
    await q("DELETE FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = ANY($1::uuid[]))", [made]);
    await q("UPDATE matches SET status = 'teams_published' WHERE id = ANY($1::uuid[]) AND status IN ('finished', 'stats_published')", [made]);
  }
  await cleanup();
});

const API = () => `http://127.0.0.1:${process.env.API_PORT || 3991}`;
let seq = 0;
// A new player who joins through the invite code (so the shared world's
// players are never archived) and is approved by the admin.
async function newPlayer(name) {
  const phone = `05265${String(90000 + ((Date.now() + seq++ * 7919) % 9999)).padStart(5, "0")}`;
  const r = await fetch(`${API()}/api/players`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fullName: name, phone, password: W().pw, joinCode: "TUE226" }) });
  const p = await r.json();
  if (!r.ok) throw new Error(`signup ${r.status} ${JSON.stringify(p)}`);
  return { ...p, phone, name };
}
const approve = async (p) => (await adminApi())("PATCH", `/api/admin/players/${p.id}`, { status: "active", is_monthly_member: false });
const loginStatus = async (p) => (await fetch(`${API()}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: p.phone, password: W().pw, orgSlug: "e2e2-fc" }) })).status;

// Everything that must not change when the player leaves the club.
async function snapshot(matchId, playerId) {
  const b = await bundle(matchId);
  return JSON.stringify({
    games: await q("SELECT id, team_a_id, team_b_id, team_a_goals, team_b_goals, penalty_winner_id FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = $1) ORDER BY id", [matchId]),
    goals: await q("SELECT id, team_id, scorer_id, assist_id, own_goal, unknown_scorer FROM goal_events WHERE game_id IN (SELECT g.id FROM game_results g JOIN pitches p ON p.id = g.pitch_id WHERE p.match_id = $1) ORDER BY id", [matchId]),
    // The table itself (the rows also carry each player's profile, whose status is what changes).
    standings: b.pitches.map((p) => p.standings.map(({ players, ...row }) => ({ ...row, players: players?.map((pl) => pl.id) }))),
    teams: await q("SELECT team_id, player_id FROM team_players WHERE player_id = $1 ORDER BY team_id", [playerId]),
    registrations: await q("SELECT id, match_id, status, payment_confirmed FROM registrations WHERE player_id = $1 ORDER BY id", [playerId]),
    stats: (await (await adminApi())("GET", `/api/players/${playerId}/stats`)).totals,
    credits: (await one("SELECT credits FROM players WHERE id = $1", [playerId])).credits,
    financial: await q("SELECT id, amount, resolved_at FROM financial_items WHERE player_id = $1 ORDER BY id", [playerId]),
    signups: await q("SELECT id, paid FROM subscription_signups WHERE player_id = $1 ORDER BY id", [playerId])
  });
}

test("archiving a player with history keeps results, goals, standings, stats and money; full admin only; reversible", async () => {
  test.setTimeout(90_000);
  const a = await adminApi();
  const x = await newPlayer("רועי ארכיון");
  await approve(x);
  // A played, published round: x scores one and assists one.
  const m = await round("R07 היסטוריה", "2029-10-07", { teams: 2, size: 2 });
  const others = await oneTimers(W().ones.slice(0, 3), 0);
  for (const p of [x, ...others]) await register(m, p);
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  let b = await bundle(m.id);
  const pitch = b.pitches.find((p) => p.teams.some((t) => t.players.some((pl) => pl.id === x.id)));
  const mine = pitch.teams.find((t) => t.players.some((pl) => pl.id === x.id));
  const theirs = pitch.teams.find((t) => t.id !== mine.id);
  const mate = mine.players.find((pl) => pl.id !== x.id);
  const g = (await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: mine.id, teamBId: theirs.id, afterGameId: null, clientKey: `r07-${Date.now()}` })).game;
  const goal = (body) => a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals`, { expectLatest: true, clientKey: `r07-g-${Date.now()}-${seq++}`, ...body });
  await goal({ scorerId: x.id, assistId: mate?.id });
  if (mate) await goal({ scorerId: mate.id, assistId: x.id });
  await goal({ scorerId: theirs.players[0].id });
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/end`, {});
  await patchMatch(m.id, { status: "finished" });
  await patchMatch(m.id, { status: "stats_published" });
  // Still open: a registration in an upcoming round, credits, an unresolved
  // refund, and a subscription month.
  const next = await round("R07 הבא", "2029-10-14", { teams: 2, size: 2 });
  await register(next, x);
  await q("UPDATE players SET credits = 2 WHERE id = $1", [x.id]);
  await q(`INSERT INTO financial_items (org_id, player_id, player_name, kind, amount, match_title, match_date)
           VALUES ($1, $2, $3, 'deleted_round_payment', 30, 'R07 מחזור שנמחק', '2029-07-29')`, [W().org, x.id, x.name]);
  const sub = await one("INSERT INTO monthly_subscriptions (org_id, year, month, status) VALUES ($1, 2031, 3, 'draft') RETURNING id", [W().org]);
  await q("INSERT INTO subscription_signups (org_id, subscription_id, player_id, paid) VALUES ($1, $2, $3, true)", [W().org, sub.id, x.id]);
  try {
    const before = await snapshot(m.id, x.id);
    state("R07 setup: x has goals, an assist and a published round", "1 · 1 · stats_published",
      `${JSON.parse(before).stats.goals} · ${mate ? JSON.parse(before).stats.assists : 1} · ${(await one("SELECT status FROM matches WHERE id = $1", [m.id])).status}`);

    // Assistants can't archive, restore, delete or even read the summary.
    const s = await apiAs(W().assistant.phone);
    const sa = await s("PATCH", `/api/admin/players/${x.id}`, { status: "inactive", confirmArchive: true }, { raw: true });
    const sd = await s("DELETE", `/api/admin/players/${x.id}`, undefined, { raw: true });
    const sr = await s("GET", `/api/admin/players/${x.id}/removal`, undefined, { raw: true });
    state("R07 assistant: archive / delete / summary refused", "403 · 403 · 403 · active", `${sa.status} · ${sd.status} · ${sr.status} · ${(await one("SELECT status FROM players WHERE id = $1", [x.id])).status}`);

    // A permanent delete is refused when there is history; nothing changes.
    const del = await a("DELETE", `/api/admin/players/${x.id}`, undefined, { raw: true });
    state("R07 delete with history refused (has_history), player and history intact", "409 · has_history · 1 · same",
      `${del.status} · ${del.body?.code} · ${(await q("SELECT 1 FROM players WHERE id = $1", [x.id])).length} · ${(await snapshot(m.id, x.id)) === before ? "same" : "changed"}`);

    // The summary lists what is still open.
    const f = await a("GET", `/api/admin/players/${x.id}/removal`);
    state("R07 summary: history and open items", "history · 1 reg · 1 refund · 2 credits",
      `${f.hasHistory ? "history" : "none"} · ${f.open.registrations.length} reg · ${f.open.financialItems.length} refund · ${f.open.credits} credits`);

    // Archiving with open items needs the explicit confirmation.
    const blind = await a("PATCH", `/api/admin/players/${x.id}`, { status: "inactive" }, { raw: true });
    state("R07 archive without confirmation refused (428), still active", "428 · confirm_archive · active",
      `${blind.status} · ${blind.body?.code} · ${(await one("SELECT status FROM players WHERE id = $1", [x.id])).status}`);
    const ok = await a("PATCH", `/api/admin/players/${x.id}`, { status: "inactive", confirmArchive: true }, { raw: true });
    const po = await one("SELECT status FROM player_organizations WHERE player_id = $1 AND org_id = $2", [x.id, W().org]);
    state("R07 archived (player + membership)", "200 · inactive · inactive", `${ok.status} · ${(await one("SELECT status FROM players WHERE id = $1", [x.id])).status} · ${po.status}`);
    const audit = await one("SELECT after_value FROM audit_log WHERE action = 'admin_archive_player' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1", [x.id]);
    state("R07 archive logged with what was open", "1 reg · 2 credits", `${audit?.after_value?.open?.registrations?.length} reg · ${audit?.after_value?.open?.credits} credits`);

    // Nothing historical or financial changed; the open registration stays.
    const after = await snapshot(m.id, x.id);
    state("R07 scores, goal records, standings, stats, team places, registrations, credits, refunds, subscriptions unchanged", before, after);
    state("R07 the upcoming registration was not cancelled", "payment_pending|attending|standby", ["payment_pending", "attending", "standby"].includes((await one("SELECT status FROM registrations WHERE match_id = $1 AND player_id = $2", [next.id, x.id])).status) ? "payment_pending|attending|standby" : "cancelled");
    b = await bundle(m.id);
    const named = b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players)).find((pl) => pl.id === x.id)?.full_name;
    state("R07 still named in the historical round", x.name, named);

    // Archived: can't sign in, register, be added or be placed on a team, and isn't in "everyone" notifications.
    const reg = await a("POST", `/api/admin/matches/${next.id}/registrations`, { playerId: x.id, status: "attending" }, { raw: true });
    const place = await a("POST", `/api/admin/teams/${theirs.id}/players`, { playerId: x.id }, { raw: true });
    state("R07 archived: login refused, admin registration refused, team placement refused", "refused · 404 · 409",
      `${(await loginStatus(x)) >= 400 ? "refused" : "allowed"} · ${reg.status} · ${place.status}`);
    const admin = await a("GET", "/api/admin");
    state("R07 archived player keeps the status the lists filter on", "inactive", admin.players.find((p) => p.id === x.id)?.status);

    // The database itself refuses to erase history (migration 024).
    let dbErr = "deleted";
    try { await q("DELETE FROM players WHERE id = $1", [x.id]); } catch (e) { dbErr = e.code; }
    state("R07 database refuses deleting a player with history (FK 23503)", "23503 · same", `${dbErr} · ${(await snapshot(m.id, x.id)) === before ? "same" : "changed"}`);

    // Restore: active again, can sign in, logged.
    const back = await a("PATCH", `/api/admin/players/${x.id}`, { status: "active" }, { raw: true });
    state("R07 restored by the full admin, can sign in again, logged", "200 · active · 200 · 1",
      `${back.status} · ${(await one("SELECT status FROM players WHERE id = $1", [x.id])).status} · ${await loginStatus(x)} · ${(await q("SELECT 1 FROM audit_log WHERE action = 'admin_restore_player' AND entity_id = $1", [x.id])).length}`);
    state("R07 history still unchanged after restore", before, await snapshot(m.id, x.id));
    // Leave the test player archived (the shared world stays as it was).
    await a("PATCH", `/api/admin/players/${x.id}`, { status: "inactive", confirmArchive: true });
  } finally {
    await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [sub.id]);
    await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub.id]);
    await q("DELETE FROM financial_items WHERE player_id = $1 AND match_title = 'R07 מחזור שנמחק'", [x.id]);
  }
});

test("a player with no history (join request added by mistake) can still be deleted for good", async () => {
  const p = await newPlayer("בקשה בטעות");
  const a = await adminApi();
  const f = await a("GET", `/api/admin/players/${p.id}/removal`);
  const del = await a("DELETE", `/api/admin/players/${p.id}`, undefined, { raw: true });
  state("R07 no history → deleted, logged", "none · 200 · 0 · 1",
    `${f.hasHistory ? "history" : "none"} · ${del.status} · ${(await q("SELECT 1 FROM players WHERE id = $1", [p.id])).length} · ${(await q("SELECT 1 FROM audit_log WHERE action = 'admin_delete_player' AND entity_id = $1", [p.id])).length}`);
});

test("UI: 'הסרה מהמועדון' explains what is kept and what stays open, archives, and can restore", async ({ page }) => {
  test.setTimeout(60_000);
  const x = await newPlayer("שירה ארכיון");
  await approve(x);
  const m = await round("R07 ממשק", "2029-10-21", { teams: 2, size: 2 });
  await register(m, x);
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await page.getByLabel(/חיפוש בין/).fill("שירה ארכיון");
  await page.locator(".li", { hasText: "שירה ארכיון" }).first().click();
  await page.locator("#remove-player").click();
  const c = page.locator(".sheet", { hasText: "להעביר את שירה ארכיון לארכיון?" });
  await c.waitFor();
  const text = await c.innerText();
  state("R07 UI confirmation: history kept, open registration listed, not cancelled", "kept · listed · stays",
    `${/ההיסטוריה שלו נשמרת/.test(text) ? "kept" : "-"} · ${text.includes("R07 ממשק") ? "listed" : "-"} · ${/ההרשמה נשארת/.test(text) ? "stays" : "-"}`);
  const { swipe } = await import("./h.js");
  await swipe(page, c, /החליקו להעברה לארכיון/);
  await page.waitForTimeout(800);
  state("R07 UI archive saved", "inactive · attending|payment_pending|standby",
    `${(await one("SELECT status FROM players WHERE id = $1", [x.id])).status} · ${["attending", "payment_pending", "standby"].includes((await one("SELECT status FROM registrations WHERE match_id = $1 AND player_id = $2", [m.id, x.id])).status) ? "attending|payment_pending|standby" : "cancelled"}`);
  const restore = page.locator("#restore-player");
  await restore.waitFor();
  await restore.click();
  await page.waitForTimeout(800);
  state("R07 UI restore saved", "active", (await one("SELECT status FROM players WHERE id = $1", [x.id])).status);
  // Assistants don't get the button.
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await login(page, W().assistant.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await page.getByLabel(/חיפוש בין/).fill("שירה ארכיון");
  await page.locator(".li", { hasText: "שירה ארכיון" }).first().click();
  await page.locator(".sheet").last().waitFor();
  state("R07 UI assistant: no remove/restore button", "0 · 0", `${await page.locator("#remove-player").count()} · ${await page.locator("#restore-player").count()}`);
  await (await adminApi())("PATCH", `/api/admin/players/${x.id}`, { status: "inactive", confirmArchive: true });
});
