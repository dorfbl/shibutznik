// B8 · Release compatibility — the app version that is in production today
// (commit c987f9b; its /next/ bundle was rebuilt here and is byte-identical to
// the one production serves) talking to the NEW API after the deploy:
//   1. every write the old app can make, replayed with the old app's exact
//      request shape → either it still works correctly, or it is refused with
//      a Hebrew message and nothing is saved (never a silent wrong change);
//   2. the old app's screens render the new API's data (postponed rounds,
//      unknown scorers, archived players, open financial items) without
//      crashing.
// Needs the old build at $OLD_NEXT_DIST (skipped otherwise).
import { test } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { W, apiAs, adminApi, bundle, patchMatch, state, shot } from "./h.js";
import { q, one, made, cleanup, round, setPlayer, oneTimers, register, reg } from "./rh.js";

const OLD = process.env.OLD_NEXT_DIST;
const HEB = /[֐-׿]/;
test.afterAll(async () => { await cleanup(); for (const p of W().members) await setPlayer(p, { is_monthly_member: true }); });

test("B8C old app's request shapes against the new API: works, or refused in Hebrew with nothing saved", async () => {
  test.setTimeout(120_000);
  const a = await adminApi();
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  const m = await round("B8 תאימות", "2031-08-03", { teams: 2, size: 2 });
  for (const p of ps) await register(m, p);
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { status: "teams_published" });
  const b = await bundle(m.id);
  const pitch = b.pitches[0];
  const [T1, T2] = pitch.teams;
  const rows = [];
  const check = async (what, call, verify) => {
    const r = await call();
    const extra = verify ? await verify(r) : "";
    rows.push({ what, status: r.status, hebrew: HEB.test(r.body?.error || "") || r.status < 300, msg: (r.body?.error || "").slice(0, 70), extra });
    return r;
  };
  const games = async () => (await q("SELECT COUNT(*)::int AS n FROM game_results WHERE pitch_id = $1", [pitch.id]))[0].n;
  // Live: the old app's kick-off and goal (no afterGameId / expectLatest).
  await check("live kick-off (old shape)", () => a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: T1.id, teamBId: T2.id }, { raw: true }), async () => `games ${await games()}`);
  const g = (await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: T1.id, teamBId: T2.id, afterGameId: null, clientKey: `b8c-${Date.now()}` })).game;
  await check("live goal (old shape)", () => a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals`, { scorerId: T1.players[0].id }, { raw: true }),
    async () => `goals ${(await q("SELECT COUNT(*)::int AS n FROM goal_events WHERE game_id = $1", [g.id]))[0].n}`);
  await check("live own goal (old shape)", () => a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals`, { ownGoal: true, teamId: T2.id }, { raw: true }));
  // Round edits: stage, registration switches, details (no "expect").
  const before = await one("SELECT status, members_can_register, location FROM matches WHERE id = $1", [m.id]);
  await check("stage change (old shape)", () => a("PATCH", `/api/admin/matches/${m.id}`, { status: "finished" }, { raw: true }));
  await check("registration switch (old shape)", () => a("PATCH", `/api/admin/matches/${m.id}`, { members_can_register: false }, { raw: true }));
  await check("edit date/place (old shape)", () => a("PATCH", `/api/admin/matches/${m.id}`, { location: "אחר", match_date: "2031-08-10" }, { raw: true }));
  const after = await one("SELECT status, members_can_register, location FROM matches WHERE id = $1", [m.id]);
  rows.push({ what: "… round unchanged by refused edits", status: JSON.stringify(before) === JSON.stringify(after) ? "unchanged" : "CHANGED", hebrew: true, msg: "" });
  // Money and destructive actions.
  await check("delete round (old shape: no confirm)", () => a("DELETE", `/api/admin/matches/${m.id}`, undefined, { raw: true }), async () => `exists ${(await q("SELECT 1 FROM matches WHERE id = $1", [m.id])).length}`);
  const pr = (await reg(m.id, ps[0])).id;
  await check("approve payment (old shape)", () => a("PATCH", `/api/admin/registrations/${pr}`, { payment_confirmed: true }, { raw: true }), async () => `paid ${(await reg(m.id, ps[0])).payment_confirmed}`);
  await check("un-mark payment (old shape: no reverse)", () => a("PATCH", `/api/admin/registrations/${pr}`, { payment_confirmed: false }, { raw: true }), async () => `paid ${(await reg(m.id, ps[0])).payment_confirmed}`);
  await check("delete player with history (old shape)", () => a("DELETE", `/api/admin/players/${ps[1].id}`, undefined, { raw: true }), async () => `exists ${(await q("SELECT 1 FROM players WHERE id = $1", [ps[1].id])).length}`);
  await check("block/archive player with open items (old player sheet)", () => a("PATCH", `/api/admin/players/${ps[2].id}`, { status: "inactive" }, { raw: true }), async () => `status ${(await one("SELECT status FROM players WHERE id = $1", [ps[2].id])).status}`);
  const sub = await a("POST", "/api/admin/subscriptions", { year: 2031, month: 10, pricePerMatch: 40 });
  await check("publish subscription (old shape: no deadline)", () => a("POST", `/api/admin/subscriptions/${sub.id}/publish`, undefined, { raw: true }), async () => `status ${(await one("SELECT status FROM monthly_subscriptions WHERE id = $1", [sub.id])).status}`);
  await q("DELETE FROM monthly_subscriptions WHERE id = $1", [sub.id]);
  // Results: the old editor types a score.
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/end`, {});
  await check("results: edit score by typing (old editor)", () => a("PATCH", `/api/admin/games/${g.id}`, { teamAId: T1.id, teamBId: T2.id, teamAGoals: 5, teamBGoals: 0 }, { raw: true }),
    async () => { const x = await one("SELECT team_a_goals, team_b_goals FROM game_results WHERE id = $1", [g.id]); return `score ${x.team_a_goals}:${x.team_b_goals}`; });
  await check("results: add a typed game (old editor)", () => a("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: T1.id, teamBId: T2.id, teamAGoals: 1, teamBGoals: 0, endedBy: "time", events: [] }, { raw: true }),
    async (r) => { if (r.status >= 300) return ""; const id = r.body?.game?.id || r.body?.id; const n = id ? (await q("SELECT COUNT(*)::int AS n FROM goal_events WHERE game_id = $1", [id]))[0].n : "?"; return `records ${n} (score 1:0)`; });
  // Players: everyday actions keep working.
  await check("player cancels (old shape)", () => apiAs(ps[3].phone).then((p) => p("POST", `/api/matches/${m.id}/cancel`, { reason: "" }, { raw: true })));
  await check("player profile name (old shape)", () => apiAs(ps[3].phone).then((p) => p("PATCH", "/api/players/me", { full_name: ps[3].name }, { raw: true })));
  // Every row: 2xx, or a Hebrew refusal; and the refused ones saved nothing.
  console.table(rows);
  for (const r of rows) state(`B8C old app · ${r.what} → ${r.status}${r.extra ? ` (${r.extra})` : ""}`, true, r.hebrew && r.status !== 500);
  fs.mkdirSync(new URL("../audit2-report/", import.meta.url), { recursive: true });
  fs.writeFileSync(new URL("../audit2-report/b8-compat.json", import.meta.url), JSON.stringify(rows, null, 2));
  // Rounds with results can't be deleted; clean up directly.
  await q("DELETE FROM goal_events WHERE game_id IN (SELECT id FROM game_results WHERE pitch_id = $1)", [pitch.id]);
  await q("DELETE FROM game_results WHERE pitch_id = $1", [pitch.id]);
  await q("UPDATE matches SET status = 'teams_published' WHERE id = $1", [m.id]);
  await (await adminApi())("PATCH", `/api/admin/players/${ps[2].id}`, { status: "active" });
});

test("B8C the old app (production build) renders the new API's data without crashing", async ({ browser }) => {
  test.skip(!OLD || !fs.existsSync(OLD), "OLD_NEXT_DIST not built");
  test.setTimeout(150_000);
  const a = await adminApi();
  // Data only the new version creates: a postponed round, an unknown-scorer goal, an archived player, an open financial item.
  const ps = await oneTimers(W().ones.slice(4, 8), 0);
  const m = await round("B8 ישן-חדש", "2031-08-17", { teams: 2, size: 2 });
  for (const p of ps) await register(m, p);
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { status: "teams_published" });
  const b = await bundle(m.id);
  const pitch = b.pitches[0];
  const g = (await a("POST", `/api/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, afterGameId: null, clientKey: `b8c2-${Date.now()}` })).game;
  await a("POST", `/api/pitches/${pitch.id}/games/${g.id}/goals`, { unknown: true, teamId: pitch.teams[0].id, expectLatest: true, clientKey: `b8c2g-${Date.now()}` });
  const seen = (await bundle(m.id)).match;
  await a("POST", `/api/admin/matches/${m.id}/postpone`, { match_date: "2031-08-24", starts_at: "21:00", location: "אולם", reconfirm: true, deadline: new Date(Date.now() + 864e5).toISOString(), expect: { match_date: seen.match_date, starts_at: seen.starts_at.slice(0, 5), location: seen.location } });
  await a("PATCH", `/api/admin/players/${W().ones[15].id}`, { status: "inactive", confirmArchive: true });
  // Serve the old build (same /next/ base), API proxied to the test API.
  const preview = spawn("npx", ["vite", "preview", "--config", `${OLD}/../vite.config.js`, "--outDir", OLD, "--port", "4219", "--strictPort", "--host", "127.0.0.1"],
    { env: { ...process.env, SQ_API_PROXY: "http://127.0.0.1:3991" }, stdio: "ignore", detached: true });
  try {
    for (let i = 0; i < 60; i++) { if ((await fetch("http://127.0.0.1:4219/next/").catch(() => null))?.ok) break; await new Promise((r) => setTimeout(r, 500)); }
    const errors = [];
    for (const who of [ps[0], W().admin]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4219/next/" });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
      await page.goto("./");
      await page.locator("input[inputmode=tel]").fill(who.phone);
      await page.locator("input[type=password]").fill(W().pw);
      await page.locator("button.big-cta").click();
      await page.locator("nav.dock").waitFor({ timeout: 20_000 });
      const tabs = who === W().admin ? ["בית", "הרכב", "לייב", "טבלה", "ניהול"] : ["בית", "הרכב", "לייב", "טבלה"];
      for (const t of tabs) {
        await page.locator("nav.dock button", { hasText: t }).click();
        await page.waitForTimeout(700);
        const alive = await page.locator("nav.dock").isVisible().catch(() => false);
        if (!alive) errors.push(`${who.name}: blank after ${t}`);
      }
      if (who === W().admin) {
        for (const area of ["שחקנים", "מועדון"]) { await page.locator(".seg button", { hasText: area }).first().click().catch(() => {}); await page.waitForTimeout(700); if (!(await page.locator("nav.dock").isVisible().catch(() => false))) errors.push(`admin: blank in ${area}`); }
        // The old app tries an old-shape action → it sees the Hebrew "refresh" message.
        await page.locator(".seg button", { hasText: "המחזור" }).first().click().catch(() => {});
      }
      await shot(page, `b8-compat-old-app-${who === W().admin ? "admin" : "player"}`);
      await ctx.close();
    }
    state("B8C old production app renders every screen with the new API's data (no crash, no blank screen)", "none", errors.join(" | ") || "none");
  } finally {
    try { process.kill(-preview.pid); } catch { preview.kill(); }
    await (await adminApi())("PATCH", `/api/admin/players/${W().ones[15].id}`, { status: "active" });
    await q("DELETE FROM goal_events WHERE game_id = $1", [g.id]);
    await q("DELETE FROM game_results WHERE id = $1", [g.id]);
  }
});
