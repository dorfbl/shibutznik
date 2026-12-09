// R06 · Remediation batch 6 — the LIVE screen and results: layout at every
// phone width (A1-03), game start/end and stale screens, D2 score ↔ goal
// records (N-F02) incl. unknown scorers, own goals, assists, penalties and
// old games without records, goal removal with undo (A1-16), historical and
// published corrections, reopening/republishing (N-F01), the last published
// table during a new round (N-F03), concurrency and retries, assistants.
// Persisted state is read from the test database after every operation.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, bundle, patchMatch, login, state, shot, toast } from "./h.js";
import { q, one, cleanup, round, oneTimers, register } from "./rh.js";

// Rounds with recorded results can't be deleted (D10, by design): the test
// removes its own games first, then deletes its rounds.
test.afterEach(async () => {
  const { made } = await import("./rh.js");
  if (made.length) {
    await q("DELETE FROM game_results WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = ANY($1::uuid[]))", [made]);
    await q("UPDATE matches SET status = 'teams_published' WHERE id = ANY($1::uuid[]) AND status IN ('finished', 'stats_published')", [made]);
  }
  await cleanup();
});
const admin = () => adminApi();
const asst = () => apiAs(W().assistant.phone);
let seq = 0;
const key = (p = "k") => `r06-${p}-${Date.now()}-${seq++}`;

// A round with published lineups: 2 teams × 2 on one pitch (or more pitches).
async function liveRound(label, date, { pitches = 1 } = {}) {
  const m = await round(`R06 ${label}`, date, { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 4 * pitches), 0);
  for (const p of ps) await register(m, p);
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  const b = await bundle(m.id);
  const pitch = b.pitches.find((p) => p.teams.every((t) => t.players.length));
  return { m, b, pitch, A: pitch.teams[0], B: pitch.teams[1] };
}
const start = async (who, pitch, A, B, after = null, k = key("g")) => who("POST", `/api/pitches/${pitch.id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: after, clientKey: k }, { raw: true });
const goal = async (who, pitch, gameId, body) => who("POST", `/api/pitches/${pitch.id}/games/${gameId}/goals`, { expectLatest: true, clientKey: key("goal"), ...body }, { raw: true });
const game = (id) => one("SELECT * FROM game_results WHERE id = $1", [id]);
const records = (id) => q("SELECT * FROM goal_events WHERE game_id = $1 ORDER BY created_at", [id]);
async function consistent(id) {
  const g = await game(id); const r = await records(id);
  return g.team_a_goals === r.filter((x) => x.team_id === g.team_a_id).length && g.team_b_goals === r.filter((x) => x.team_id === g.team_b_id).length;
}
// The admin screen shows the club's current round; open this test's round
// from the round strip (other rounds may exist in the full suite).
async function openRound(page, isoDate) {
  const [, mm, dd] = isoDate.split("-").map(Number);
  await page.locator(".fixture-strip .kpi", { hasText: `${dd}.${mm}` }).first().click();
  await page.locator(".stage.now").waitFor();
  await page.waitForTimeout(600);
}
const goalsOf = async (p) => (await (await admin())("GET", `/api/players/${p.id}/stats`)).totals;

// ── A1-03: layout ──
test("LIVE layout: no sideways scroll, clock / score / names / goal buttons visible, 320–430 px, night + day, long names", async ({ browser }) => {
  test.setTimeout(150_000);
  const { m, pitch, A, B } = await liveRound("layout", "2029-07-01");
  const longPlayer = A.players[0];
  await q("UPDATE teams SET color_name = 'סגול לילך מנצנץ' WHERE id = $1", [A.id]);
  await q("UPDATE players SET full_name = 'אלכסנדר בן־אברהם רוזנבלום' WHERE id = $1", [longPlayer.id]);
  try {
    const a = await admin();
    const g = (await start(a, pitch, A, B)).body.game;
    await goal(a, pitch, g.id, { scorerId: longPlayer.id });
    for (const [width, height, theme] of [[320, 568, "night"], [360, 780, "night"], [375, 667, "night"], [390, 844, "night"], [430, 932, "night"], [320, 568, "day"], [390, 844, "day"]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, locale: "he-IL", baseURL: "http://127.0.0.1:4217/next/" });
      if (theme === "day") await ctx.addInitScript(() => localStorage.setItem("sq:theme", "day"));
      const page = await ctx.newPage();
      await login(page, W().admin.phone);
      await page.locator("nav.dock button", { hasText: "לייב" }).click();
      await page.locator(".goal-pad button").first().waitFor();
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const dockTop = document.querySelector("nav.dock").getBoundingClientRect().top;
        // Elements with no size (hidden halves of the flip digits) can't be clipped.
        const inside = (sel) => [...document.querySelectorAll(sel)].every((el) => { const b = el.getBoundingClientRect(); return !b.width || (b.left >= -1 && b.right <= vw + 1); });
        const all = [...document.querySelectorAll(".screen *")].filter((el) => !el.closest(".hscroll"));
        const over = all.filter((el) => { const b = el.getBoundingClientRect(); return b.width && (b.right > vw + 1 || b.left < -1); }).length;
        const pad = [...document.querySelectorAll(".goal-pad button")].map((el) => el.getBoundingClientRect());
        return {
          scroll: document.documentElement.scrollWidth > vw, over, everything: inside(".timer *") && inside(".scoreboard *") && inside(".goal-pad *") && inside(".live-actions *"),
          padOnScreen: pad.every((b) => b.bottom <= dockTop + 1), padTargets: pad.every((b) => b.width >= 44 && b.height >= 44),
          scoreOnScreen: document.querySelector(".scoreboard").getBoundingClientRect().bottom <= dockTop
        };
      });
      state(`R06 LIVE ${width}px ${theme}: no sideways scroll, nothing clipped`, "ok", r.scroll || r.over || !r.everything ? `scroll=${r.scroll} over=${r.over} inside=${r.everything}` : "ok");
      state(`R06 LIVE ${width}px ${theme}: score and goal buttons on the first screen, big targets`, "ok", r.scoreOnScreen && r.padOnScreen && r.padTargets ? "ok" : JSON.stringify(r));
      if (width === 320) await shot(page, `r06-live-${theme}-320`);
      await ctx.close();
    }
  } finally {
    await q("UPDATE players SET full_name = $2 WHERE id = $1", [longPlayer.id, longPlayer.full_name]);
  }
  void m;
});

test("LIVE layout with two active pitches: the pitch switcher fits and switching keeps each pitch's own game", async ({ browser }) => {
  const { m } = await liveRound("two pitches", "2029-07-02", { pitches: 2 });
  const b = await bundle(m.id);
  const used = b.pitches.filter((p) => p.teams.every((t) => t.players.length));
  state("R06 two pitches with teams", 2, used.length);
  const a = await admin();
  const g1 = (await start(a, used[0], used[0].teams[0], used[0].teams[1])).body.game;
  const g2 = (await start(a, used[1], used[1].teams[0], used[1].teams[1])).body.game;
  await goal(a, used[1], g2.id, { scorerId: used[1].teams[0].players[0].id });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, locale: "he-IL", baseURL: "http://127.0.0.1:4217/next/" });
  const page = await ctx.newPage();
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  await page.locator("#pitch-switcher .seg").waitFor();
  state("R06 pitch switcher fits at 320", false, await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth));
  const fit = await page.evaluate(() => {
    const dockTop = document.querySelector("nav.dock").getBoundingClientRect().top;
    return [...document.querySelectorAll(".goal-pad button")].every((b) => b.getBoundingClientRect().bottom <= dockTop + 1);
  });
  state("R06 two pitches at 320×568: both goal buttons fully above the navigation bar", true, fit);
  await page.locator(".seg button", { hasText: used[1].label }).click();
  await page.locator("#live-game").filter({ hasText: used[1].label }).waitFor();
  state("R06 the active pitch is named on the game card", true, (await page.locator("#live-game .kicker").innerText()).includes(used[1].label));
  state("R06 the second pitch shows its own score", "0:1", ((await page.locator(".scoreboard").getAttribute("aria-label")) || "").match(/\d+/g)?.join(":") === "1:0" ? "0:1" : await page.locator(".scoreboard").getAttribute("aria-label"));
  void g1;
  await ctx.close();
});

// ── Games: start, end, consecutive, stale ──
test("games: start, end, the same teams again, a stale phone can't score into an ended or older game", async ({ page }) => {
  const { pitch, A, B } = await liveRound("games", "2029-07-08");
  const a = await admin();
  const g1 = (await start(a, pitch, A, B)).body.game;
  state("R06 goal into the running game", 201, (await goal(a, pitch, g1.id, { scorerId: A.players[0].id })).status);
  const end = await a("POST", `/api/pitches/${pitch.id}/games/${g1.id}/end`, {}, { raw: true });
  state("R06 ending a game is saved", true, Boolean((await game(g1.id)).ended_at) && end.status === 200);
  state("R06 ending again is a no-op (retry)", 200, (await a("POST", `/api/pitches/${pitch.id}/games/${g1.id}/end`, {}, { raw: true })).status);
  const late = await goal(a, pitch, g1.id, { scorerId: B.players[0].id });
  state("R06 a goal for an ended game is refused with a Hebrew reason", "409 · game_ended · he", `${late.status} · ${late.body?.code} · ${/הסתיים/.test(late.body?.error) ? "he" : late.body?.error}`);
  state("R06 … and not recorded", 1, (await records(g1.id)).length);
  const reopened = await a("POST", `/api/pitches/${pitch.id}/games/${g1.id}/reopen`, {}, { raw: true });
  state("R06 reopening the last game (ended by mistake)", "200 · open", `${reopened.status} · ${(await game(g1.id)).ended_at ? "ended" : "open"}`);
  state("R06 … then the goal goes in", 201, (await goal(a, pitch, g1.id, { scorerId: B.players[0].id })).status);
  // Same two teams again: a new game, and kicking off ends the previous one.
  const g2 = (await start(a, pitch, A, B, g1.id)).body.game;
  state("R06 consecutive game, same teams: a second game", 2, (await q("SELECT 1 FROM game_results WHERE pitch_id = $1", [pitch.id])).length);
  state("R06 kicking off ended the previous game", true, Boolean((await game(g1.id)).ended_at));
  const stale = await goal(a, pitch, g1.id, { scorerId: A.players[0].id });
  state("R06 a stale phone scoring into the previous game is refused", "409 · stale_game", `${stale.status} · ${stale.body?.code}`);
  state("R06 reopening an older game from the live screen is refused", 409, (await a("POST", `/api/pitches/${pitch.id}/games/${g1.id}/reopen`, {}, { raw: true })).status);
  state("R06 both games consistent", "true · true", `${await consistent(g1.id)} · ${await consistent(g2.id)}`);
  // UI: a phone still showing game 2 after another phone started game 3.
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  await page.locator(".goal-pad button").first().waitFor();
  await start(a, pitch, A, B, g2.id);
  await page.locator(".goal-pad button").first().click();
  await page.locator(".sheet", { hasText: "מי הבקיע?" }).getByRole("button", { name: "לא ידוע מי הבקיע" }).click();
  await toast(page, "התחיל משחק חדש");
  state("R06 stale screen: nothing added to game 2", 0, (await records(g2.id)).length);
  await page.locator("#live-game").filter({ hasText: "משחק 3" }).waitFor();
  state("R06 stale screen moved to the new game", true, await page.locator("#live-game").filter({ hasText: "משחק 3" }).isVisible());
});

// ── D2 on the live screen: unknown scorer, own goal, assist; stats ──
test("live goals: known scorer with assist, unknown scorer, own goal — score = records, only real scorers get stats", async ({ page }) => {
  const { pitch, A, B } = await liveRound("d2 live", "2029-07-15");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  const [s1, s2] = A.players;
  const before = { s1: await goalsOf(s1), s2: await goalsOf(s2) };
  await goal(a, pitch, g.id, { scorerId: s1.id, assistId: s2.id });
  const unk = await goal(a, pitch, g.id, { unknown: true, teamId: A.id });
  state("R06 unknown-scorer goal accepted", 201, unk.status);
  await goal(a, pitch, g.id, { ownGoal: true, teamId: B.id });
  const g1 = await game(g.id);
  state("R06 score after scorer + unknown for A, own goal for B", "2:1", `${g1.team_a_goals}:${g1.team_b_goals}`);
  state("R06 score equals the goal records", true, await consistent(g.id));
  const rec = await records(g.id);
  state("R06 unknown goal: no player, flagged", "null · true", `${rec[1].scorer_id} · ${rec[1].unknown_scorer}`);
  const after = { s1: await goalsOf(s1), s2: await goalsOf(s2) };
  state("R06 stats: scorer +1 goal, assister +1 assist, nobody credited for unknown/own goal", "1 · 1 · 0", `${after.s1.goals - before.s1.goals} · ${after.s2.assists - before.s2.assists} · ${after.s2.goals - before.s2.goals}`);
  // UI: the unknown option is there and records into the running game.
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  await page.getByRole("button", { name: `גול ל${B.color_name}` }).click();
  await page.locator(".sheet", { hasText: "מי הבקיע?" }).getByRole("button", { name: "לא ידוע מי הבקיע" }).click();
  await page.locator(".celebrate").waitFor();
  state("R06 UI unknown scorer recorded (DB)", "2:2", `${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals}`);
  await page.waitForTimeout(1600);
  state("R06 UI lists it as 'כובש לא ידוע'", true, (await page.locator("#goal-list").innerText()).includes("כובש לא ידוע"));
});

// ── A1-16: removal and undo ──
test("goal removal: immediate, undo restores goal / scorer / assist / penalty winner exactly once; repeats are safe", async ({ page }) => {
  const { pitch, A, B } = await liveRound("undo", "2029-07-22");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id, assistId: A.players[1].id });
  await goal(a, pitch, g.id, { scorerId: B.players[0].id });
  await a("PATCH", `/api/pitches/${pitch.id}/games/${g.id}`, { penaltyWinnerId: B.id });
  const target = (await records(g.id)).find((x) => x.team_id === A.id);
  const del = await a("DELETE", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}`, undefined, { raw: true });
  const afterDel = await game(g.id);
  state("R06 removal is immediate: score down, penalty winner cleared (not level)", "0:1 · null", `${afterDel.team_a_goals}:${afterDel.team_b_goals} · ${afterDel.penalty_winner_id}`);
  state("R06 removal returns an undo id", true, Boolean(del.body?.undoId));
  const again = await a("DELETE", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}`, undefined, { raw: true });
  state("R06 repeated removal (retry / second phone) is a no-op", "200 · alreadyGone", `${again.status} · ${again.body?.alreadyGone ? "alreadyGone" : "?"}`);
  const [u1, u2] = await Promise.all([1, 2].map(() => a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}/restore`, { undoId: del.body.undoId }, { raw: true })));
  state("R06 two undo requests at once: both answered OK", "200 · 200", `${u1.status} · ${u2.status}`);
  const back = (await records(g.id)).filter((x) => x.id === target.id);
  state("R06 restored exactly once, same goal id / scorer / assist / team", "1 · same", `${back.length} · ${back[0] && back[0].scorer_id === target.scorer_id && back[0].assist_id === target.assist_id && back[0].team_id === target.team_id ? "same" : JSON.stringify(back[0])}`);
  const afterUndo = await game(g.id);
  state("R06 undo restores the score and the shoot-out winner", `1:1 · ${B.id}`, `${afterUndo.team_a_goals}:${afterUndo.team_b_goals} · ${afterUndo.penalty_winner_id}`);
  // Undo of an older removal after the goal was removed again: refused.
  const del2 = await a("DELETE", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}`, undefined, { raw: true });
  const old = await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}/restore`, { undoId: del.body.undoId }, { raw: true });
  state("R06 an outdated undo can't bring back a goal removed again later", 409, old.status);
  state("R06 … the current removal's undo still works", 200, (await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}/restore`, { undoId: del2.body.undoId }, { raw: true })).status);
  // Another admin's goal in between is not overwritten by an undo.
  const del3 = await a("DELETE", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}`, undefined, { raw: true });
  await goal(await asst(), pitch, g.id, { scorerId: B.players[1].id });
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals/${target.id}/restore`, { undoId: del3.body.undoId });
  state("R06 undo keeps a goal another admin added meanwhile", "1:2 · consistent", `${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals} · ${await consistent(g.id) ? "consistent" : "broken"}`);
  // UI: trash → undo bar → ביטול.
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  const n = (await records(g.id)).length;
  await page.getByRole("button", { name: "מחיקת שער" }).first().click();
  await page.locator("#undo-bar").waitFor();
  state("R06 UI: no confirmation, removed at once", n - 1, (await records(g.id)).length);
  await shot(page, "r06-undo-bar");
  await page.locator("#undo-bar").getByRole("button", { name: "ביטול" }).click();
  await toast(page, "השער הוחזר");
  state("R06 UI: undo restored it", n, (await records(g.id)).length);
  state("R06 UI: score still equals records", true, await consistent(g.id));
});

test("undo with no network answer: the undo stays available and a retry is harmless", async ({ page }) => {
  const { pitch, A, B } = await liveRound("undo offline", "2029-07-23");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  await page.getByRole("button", { name: "מחיקת שער" }).first().click();
  await page.locator("#undo-bar").waitFor();
  await page.route("**/restore", (r) => r.abort("internetdisconnected"));
  await page.locator("#undo-bar").getByRole("button", { name: "ביטול" }).click();
  await page.locator("#undo-bar", { hasText: "הביטול לא נשמר" }).waitFor();
  state("R06 failed undo: still offered, goal still removed", "offered · 0", `${await page.locator("#undo-bar").isVisible() ? "offered" : "gone"} · ${(await records(g.id)).length}`);
  await page.unroute("**/restore");
  await page.locator("#undo-bar").getByRole("button", { name: "ביטול" }).click();
  await toast(page, "השער הוחזר");
  state("R06 retry restores it once", "1 · 1:0", `${(await records(g.id)).length} · ${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals}`);
  void B;
});

// ── Concurrency ──
test("concurrency: simultaneous goals, the same kick-off twice, end vs goal, correction vs goal, retries", async () => {
  const { pitch, A, B } = await liveRound("concurrency", "2029-07-29");
  const a = await admin(); const s = await asst();
  const [k1, k2] = await Promise.all([start(a, pitch, A, B, null, key("ko")), start(s, pitch, A, B, null, key("ko"))]);
  state("R06 two admins start the same game: one game, the other told", "1 game · 201+409", `${(await q("SELECT 1 FROM game_results WHERE pitch_id = $1", [pitch.id])).length} game · ${[k1.status, k2.status].sort().join("+")}`);
  const g = (k1.status === 201 ? k1 : k2).body.game;
  const [x, y] = await Promise.all([goal(a, pitch, g.id, { scorerId: A.players[0].id }), goal(s, pitch, g.id, { scorerId: B.players[0].id })]);
  state("R06 two admins score at once: both goals kept", "201 · 201 · 1:1", `${x.status} · ${y.status} · ${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals}`);
  const k = key("retry");
  const [r1, r2] = await Promise.all([1, 2].map(() => goal(a, pitch, g.id, { scorerId: A.players[1].id, clientKey: k })));
  state("R06 the same goal sent twice (retry): recorded once", "1 · 2:1", `${(await q("SELECT 1 FROM goal_events WHERE game_id = $1 AND client_key = $2", [g.id, k])).length} · ${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals}`);
  void r1; void r2;
  const kk = key("ko2");
  const [s1, s2] = await Promise.all([start(a, pitch, A, B, g.id, kk), start(a, pitch, A, B, g.id, kk)]);
  state("R06 the same kick-off retried: one new game", "2 games", `${(await q("SELECT 1 FROM game_results WHERE pitch_id = $1", [pitch.id])).length} games`);
  const g2 = s1.body.game || s2.body.game;
  const [ended, late] = await Promise.all([a("POST", `/api/pitches/${pitch.id}/games/${g2.id}/end`, {}, { raw: true }), goal(s, pitch, g2.id, { scorerId: A.players[0].id })]);
  state("R06 end vs goal: the goal is either in (before the end) or refused — never lost silently", true, ended.status === 200 && ((late.status === 201 && (await records(g2.id)).length === 1) || (late.status === 409 && (await records(g2.id)).length === 0)));
  state("R06 … score equals records", true, await consistent(g2.id));
  await a("POST", `/api/pitches/${pitch.id}/games/${g2.id}/reopen`, {});
  await goal(a, pitch, g2.id, { scorerId: B.players[0].id });
  const victim = (await records(g2.id))[0];
  const [rm, add] = await Promise.all([a("DELETE", `/api/pitches/${pitch.id}/games/${g2.id}/goals/${victim.id}`, undefined, { raw: true }), goal(s, pitch, g2.id, { scorerId: B.players[1].id })]);
  state("R06 correction while another admin scores: both applied, consistent", "200 · 201 · true", `${rm.status} · ${add.status} · ${await consistent(g2.id)}`);
  const ev = await q("SELECT action FROM audit_log WHERE action IN ('goal_removed','game_ended','game_reopened') AND (after_value->>'gameId' = $1::text OR entity_id::text = $1::text)", [g2.id]);
  state("R06 the activity log has the end, the reopen and the removal", true, ["goal_removed", "game_ended", "game_reopened"].every((x) => ev.some((e) => e.action === x)));
});

// ── Admin results: D2 on recorded / historical games ──
test("admin corrections: + asks who scored, − removes a chosen goal, old games without records, score PATCH refused, stats recalculated", async ({ page }) => {
  const { m, pitch, A, B } = await liveRound("admin d2", "2029-08-05");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id });
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/end`, {});
  const [p0, p1] = A.players;
  const base = { p0: await goalsOf(p0), p1: await goalsOf(p1) };
  await a("POST", `/api/admin/games/${g.id}/goals`, { teamId: A.id, scorerId: p1.id, mode: "raise" });
  state("R06 '+' with a scorer: 2:0, p1 +1 goal", "2:0 · 1", `${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals} · ${(await goalsOf(p1)).goals - base.p1.goals}`);
  await a("POST", `/api/admin/games/${g.id}/goals`, { teamId: B.id, unknown: true, mode: "raise" });
  await a("POST", `/api/admin/games/${g.id}/goals`, { teamId: B.id, ownGoal: true, mode: "raise" });
  state("R06 '+' unknown and own goal: 2:2, consistent", "2:2 · true", `${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals} · ${await consistent(g.id)}`);
  const p1goal = (await records(g.id)).find((x) => x.scorer_id === p1.id);
  await a("PATCH", `/api/admin/games/${g.id}/goals/${p1goal.id}`, { scorerId: p0.id });
  state("R06 correcting the scorer moves the goal between players, score unchanged", "p0 +1 · p1 +0 · 2:2", `p0 +${(await goalsOf(p0)).goals - base.p0.goals} · p1 +${(await goalsOf(p1)).goals - base.p1.goals} · ${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals}`);
  const rm = await a("DELETE", `/api/admin/games/${g.id}/goals/${p1goal.id}`);
  state("R06 '−' removes the chosen goal: 1:2, stats −1, undo offered", "1:2 · p0 +0 · undo", `${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals} · p0 +${(await goalsOf(p0)).goals - base.p0.goals} · ${rm.undo ? "undo" : "none"}`);
  const patchScore = await a("PATCH", `/api/admin/games/${g.id}`, { teamAGoals: 5, teamBGoals: 2 }, { raw: true });
  state("R06 typing a new score (classic app) is refused with a link to the new app (/), nothing changed", "428 · / · 1:2", `${patchScore.status} · ${patchScore.body?.nextUrl} · ${(await game(g.id)).team_a_goals}:${(await game(g.id)).team_b_goals}`);
  const teamSwap = await a("PATCH", `/api/admin/games/${g.id}`, { teamAId: B.id, teamBId: A.id }, { raw: true });
  state("R06 changing the teams of a game with goals is refused (goals would point at the wrong team)", 409, teamSwap.status);
  const stale = await a("PATCH", `/api/admin/games/${g.id}`, { endedBy: "two_goals", expect: { endedBy: "something-else" } }, { raw: true });
  state("R06 stale game edit refused (another admin changed it)", 409, stale.status);
  // An old game typed as a score only (before D2): 3:1 with one record.
  const old = (await one(`INSERT INTO game_results (org_id, pitch_id, team_a_id, team_b_id, team_a_goals, team_b_goals, sort_order, ended_at)
    VALUES ((SELECT org_id FROM pitches WHERE id = $1), $1, $2, $3, 3, 1, 0, now()) RETURNING *`, [pitch.id, A.id, B.id]));
  await q("INSERT INTO goal_events (org_id, game_id, scorer_id, team_id) VALUES ($1, $2, $3, $4)", [old.org_id, old.id, p0.id, A.id]);
  await a("POST", `/api/admin/games/${old.id}/goals`, { teamId: A.id, scorerId: p1.id, mode: "backfill" });
  state("R06 old game: naming a goal without a record keeps the score", "3:1 · 2 records", `${(await game(old.id)).team_a_goals}:${(await game(old.id)).team_b_goals} · ${(await records(old.id)).filter((x) => x.team_id === A.id).length} records`);
  await a("POST", `/api/admin/games/${old.id}/unrecorded/remove`, { teamId: A.id });
  state("R06 old game: lowering removes a goal without a record — no player loses a goal", "2:1 · 2 records", `${(await game(old.id)).team_a_goals}:${(await game(old.id)).team_b_goals} · ${(await records(old.id)).filter((x) => x.team_id === A.id).length} records`);
  state("R06 … and can't go below the records", 409, (await a("POST", `/api/admin/games/${old.id}/unrecorded/remove`, { teamId: A.id }, { raw: true })).status);
  // UI: '+' opens the scorer picker; "unknown" records at once.
  await patchMatch(m.id, { status: "finished" });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await openRound(page, "2029-08-05");
  await page.locator(".stage.now").getByRole("button", { name: /תוצאות/ }).first().click();
  const rs = page.locator(".sheet", { has: page.locator(".seg button", { hasText: "מצטיינים" }) });
  await rs.getByRole("button", { name: "עריכה" }).last().click();
  const ed = page.locator("#game-editor");
  state("R06 UI: the editor says which game and that it's a finished game", true, /שהסתיים/.test(await page.locator("#editing-which").innerText()));
  const was = await game(g.id);
  await ed.getByRole("button", { name: "הוספה" }).first().click();
  await page.locator(".sheet", { hasText: "מי הבקיע?" }).getByRole("button", { name: "לא ידוע מי הבקיע" }).click();
  await toast(page, "השער נוסף");
  const now = await game(g.id);
  state("R06 UI '+' → unknown: one more goal, consistent", `${was.team_a_goals + was.team_b_goals + 1} · true`, `${now.team_a_goals + now.team_b_goals} · ${await consistent(g.id)}`);
  await shot(page, "r06-admin-editor");
});

test("historical edits never touch the live game; typed games go before it; published corrections show to players at once", async () => {
  const { m, pitch, A, B } = await liveRound("history", "2029-08-12");
  const a = await admin();
  const g1 = (await start(a, pitch, A, B)).body.game;
  const g2 = (await start(a, pitch, A, B, g1.id)).body.game;
  await a("POST", `/api/admin/games/${g1.id}/goals`, { teamId: A.id, scorerId: A.players[0].id, mode: "raise" });
  state("R06 editing game 1 leaves the live game 2 as the newest, untouched", `${g2.id} · 0:0`, `${(await one("SELECT id FROM game_results WHERE pitch_id = $1 ORDER BY sort_order DESC LIMIT 1", [pitch.id])).id} · ${(await game(g2.id)).team_a_goals}:${(await game(g2.id)).team_b_goals}`);
  await a("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: B.id, teamBId: A.id, teamAGoals: 1, teamBGoals: 0, events: [] });
  const newest = await one("SELECT id FROM game_results WHERE pitch_id = $1 ORDER BY sort_order DESC LIMIT 1", [pitch.id]);
  state("R06 a game typed during play goes before the live game", g2.id, newest.id);
  state("R06 … phones still score into the live game", 201, (await goal(a, pitch, g2.id, { scorerId: B.players[0].id })).status);
  const typed = await one("SELECT * FROM game_results WHERE pitch_id = $1 AND team_a_id = $2 AND id NOT IN ($3, $4)", [pitch.id, B.id, g1.id, g2.id]);
  state("R06 typed game: its goal without a scorer is recorded as unknown (no player credited)", "1 · unknown", `${(await records(typed.id)).length} · ${(await records(typed.id))[0]?.unknown_scorer ? "unknown" : "?"}`);
  // Publish, then correct while published: players see it at once.
  await patchMatch(m.id, { status: "finished" });
  await patchMatch(m.id, { status: "stats_published" });
  const player = await apiAs(A.players[0].phone || W().ones.find((o) => o.id === A.players[0].id).phone);
  const before = (await player("GET", `/api/matches/${m.id}/bundle`)).games.find((x) => x.id === g1.id);
  await a("POST", `/api/admin/games/${g1.id}/goals`, { teamId: B.id, unknown: true, mode: "raise" });
  const after = (await player("GET", `/api/matches/${m.id}/bundle`)).games.find((x) => x.id === g1.id);
  state("R06 correcting a published result: players see it right away", `${before.team_a_goals}:${before.team_b_goals + 1}`, `${after.team_a_goals}:${after.team_b_goals}`);
  const logged = await one("SELECT after_value->>'published' AS p FROM audit_log WHERE action = 'admin_add_goal' AND after_value->>'game_id' = $1 ORDER BY created_at DESC LIMIT 1", [g1.id]);
  state("R06 … logged as a correction of published results", "true", logged?.p);
});

// ── N-F01: publishing and reopening ──
test("results: publish once, reopening needs an informed confirmation, nothing is lost, republish", async ({ page }) => {
  const { m, pitch, A, B } = await liveRound("publish", "2029-08-19");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id });
  await patchMatch(m.id, { status: "finished" });
  const [p1, p2] = await Promise.all([1, 2].map(() => a("PATCH", `/api/admin/matches/${m.id}`, { status: "stats_published", expect: { status: "finished" } }, { raw: true })));
  state("R06 publishing twice at once: published once, the second told", "200+409", [p1.status, p2.status].sort().join("+"));
  state("R06 one publish entry in the log", 1, (await q("SELECT 1 FROM audit_log WHERE action = 'admin_publish_results' AND entity_id = $1", [m.id])).length);
  const pubAt = (await one("SELECT results_published_at FROM matches WHERE id = $1", [m.id])).results_published_at;
  const blind = await a("PATCH", `/api/admin/matches/${m.id}`, { status: "finished", expect: { status: "stats_published" } }, { raw: true });
  state("R06 un-publishing without the confirmation is refused (classic app: link to the new app, /)", "428 · / · stats_published", `${blind.status} · ${blind.body?.nextUrl} · ${(await one("SELECT status FROM matches WHERE id = $1", [m.id])).status}`);
  // UI: the reopen explains the consequence and asks.
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await openRound(page, "2029-08-19");
  state("R06 UI: results state shown as published", "published", await page.locator("#results-state-line").getAttribute("data-state"));
  await page.locator(".stage.done", { hasText: "הסתיים" }).getByRole("button", { name: "חזרה לשלב הזה" }).click();
  const ask = page.locator(".sheet", { hasText: "לפתוח מחדש תוצאות שפורסמו?" });
  await ask.waitFor();
  const text = await ask.innerText();
  state("R06 UI: the confirmation says what happens and that nothing is deleted", true, /עד שתפרסמו שוב/.test(text) && /שום דבר לא נמחק/.test(text));
  await ask.getByRole("button", { name: "השארה" }).click();
  await page.waitForTimeout(500);
  state("R06 UI: keeping it changes nothing", "stats_published", (await one("SELECT status FROM matches WHERE id = $1", [m.id])).status);
  const ok = await a("PATCH", `/api/admin/matches/${m.id}`, { status: "finished", expect: { status: "stats_published" }, confirmReopenResults: true }, { raw: true });
  state("R06 confirmed reopen: done, games and goals kept, publish date kept", "200 · 1 · 1 · kept", `${ok.status} · ${(await q("SELECT 1 FROM game_results WHERE pitch_id = $1", [pitch.id])).length} · ${(await records(g.id)).length} · ${String((await one("SELECT results_published_at FROM matches WHERE id = $1", [m.id])).results_published_at) === String(pubAt) ? "kept" : "lost"}`);
  await page.reload();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await openRound(page, "2029-08-19");
  state("R06 UI: 'awaiting republication', not 'draft'", "republish", await page.locator("#results-state-line").getAttribute("data-state"));
  await a("PATCH", `/api/admin/matches/${m.id}`, { status: "stats_published", expect: { status: "finished" } });
  const re = await one("SELECT after_value->>'republish' AS r FROM audit_log WHERE action = 'admin_publish_results' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1", [m.id]);
  state("R06 republished, logged as a republication", "true", re?.r);
});

// ── N-F03: the last published table during a new round ──
test("the last published table stays on the Table tab while the next round is prepared and played", async ({ browser }) => {
  const { m, pitch, A, B } = await liveRound("table", "2029-08-26");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id });
  await patchMatch(m.id, { status: "finished" });
  await patchMatch(m.id, { status: "stats_published" });
  await q("UPDATE matches SET title = 'מחזור הטבלה' WHERE id = $1", [m.id]);
  const next = await round("R06 next", "2029-09-02", { teams: 2, size: 2 });
  const me = W().ones.find((o) => o.id === A.players[0].id) || W().members[0];
  const boot = await (await apiAs(me.phone))("GET", "/api/bootstrap");
  state("R06 bootstrap: active = the new round, lastPublished = the published one", `${next.id} · ${m.id}`, `${boot.activeMatch?.match.id} · ${boot.lastPublished?.match.id}`);
  state("R06 the published table has its games (not withheld)", true, (boot.lastPublished?.games || []).length > 0);
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const pp = await ctx.newPage();
  await login(pp, me.phone);
  await pp.locator("nav.dock button", { hasText: "טבלה" }).click();
  await pp.locator("table.table").waitFor();
  state("R06 Table tab shows the table, labelled with its round", true, (await pp.locator("#table-of").innerText()).includes("מחזור הטבלה"));
  state("R06 … marked official", true, (await pp.locator("#table-of").innerText()).includes("רשמי"));
  await shot(pp, "r06-table-during-next-round");
  await ctx.close();
});

// ── Assistants on the live screen and results ──
test("assistants run live scoring, corrections with undo, and publishing results", async () => {
  const { m, pitch, A, B } = await liveRound("assistant", "2029-09-09");
  const s = await asst();
  const k = await start(s, pitch, A, B);
  state("R06 assistant starts a game", 201, k.status);
  const g = k.body.game;
  state("R06 assistant scores (unknown scorer)", 201, (await goal(s, pitch, g.id, { unknown: true, teamId: A.id })).status);
  const gl = (await records(g.id))[0];
  const d = await s("DELETE", `/api/pitches/${pitch.id}/games/${g.id}/goals/${gl.id}`, undefined, { raw: true });
  state("R06 assistant removes and undoes", "200 · 200", `${d.status} · ${(await s("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals/${gl.id}/restore`, { undoId: d.body.undoId }, { raw: true })).status}`);
  state("R06 assistant ends the game", 200, (await s("POST", `/api/pitches/${pitch.id}/games/${g.id}/end`, {}, { raw: true })).status);
  state("R06 assistant corrects through results", 200, (await s("POST", `/api/admin/games/${g.id}/goals`, { teamId: B.id, scorerId: B.players[0].id, mode: "raise" }, { raw: true })).status);
  state("R06 assistant finishes and publishes", "200 · 200", `${(await s("PATCH", `/api/admin/matches/${m.id}`, { status: "finished", expect: { status: "teams_published" } }, { raw: true })).status} · ${(await s("PATCH", `/api/admin/matches/${m.id}`, { status: "stats_published", expect: { status: "finished" } }, { raw: true })).status}`);
  state("R06 everything consistent", true, await consistent(g.id));
  const log = await s("GET", "/api/admin/activity?group=round");
  state("R06 the assistant's log shows the game events", true, ["goal_removed", "goal_restored", "game_ended", "admin_publish_results"].every((x) => log.some((r) => r.action === x)));
});

test("deleting a game: in-app confirmation (A1-17), nothing on cancel, snapshot kept in the log", async ({ page }) => {
  const { pitch, A, B } = await liveRound("delete game", "2029-09-16");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id });
  let nativeDialog = false;
  page.on("dialog", async (dl) => { nativeDialog = true; await dl.dismiss(); });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  await page.getByRole("button", { name: "מחיקת משחק" }).click();
  const ask = page.locator(".sheet", { hasText: /למחוק את משחק/ });
  await ask.waitFor();
  state("R06 no native browser dialog", false, nativeDialog);
  state("R06 the confirmation says how many goals go with it", true, /1 שערים/.test(await ask.innerText()));
  await ask.getByRole("button", { name: "השארה" }).click();
  await page.waitForTimeout(500);
  state("R06 cancel keeps the game", 1, (await q("SELECT 1 FROM game_results WHERE id = $1", [g.id])).length);
  await page.getByRole("button", { name: "מחיקת משחק" }).click();
  await ask.getByRole("button", { name: "מחיקת המשחק" }).click();
  await toast(page, "המשחק נמחק");
  state("R06 confirmed: game and its goals deleted", "0 · 0", `${(await q("SELECT 1 FROM game_results WHERE id = $1", [g.id])).length} · ${(await records(g.id)).length}`);
  state("R06 … with a snapshot in the activity log", 1, (await q("SELECT 1 FROM audit_log WHERE action = 'admin_delete_game' AND entity_id = $1 AND jsonb_array_length(before_value->'goals') = 1", [g.id])).length);
});

test("refresh during a game and coming back after a network drop keep the same game and score", async ({ page }) => {
  const { pitch, A, B } = await liveRound("refresh", "2029-09-23");
  const a = await admin();
  const g = (await start(a, pitch, A, B)).body.game;
  await goal(a, pitch, g.id, { scorerId: A.players[0].id });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  await page.locator(".goal-pad button").first().waitFor();
  await page.reload();
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  state("R06 after a refresh: same game, same score", "1:0", ((await page.locator(".scoreboard").getAttribute("aria-label")) || "").match(/\d+/g)?.join(":"));
  await page.context().setOffline(true);
  await goal(a, pitch, g.id, { scorerId: B.players[0].id }); // another phone scores meanwhile
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(() => /1\D+1/.test(document.querySelector(".scoreboard")?.getAttribute("aria-label") || ""), null, { timeout: 10_000 }).catch(() => {});
  state("R06 back online: the other phone's goal shows", "1:1", ((await page.locator(".scoreboard").getAttribute("aria-label")) || "").match(/\d+/g)?.join(":"));
});
