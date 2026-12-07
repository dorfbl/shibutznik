// Shared helpers for the remediation regression specs (r03b, r04).
// Rounds are built through the API and deleted afterwards (with the explicit
// confirmation the server now requires); persisted state is read straight
// from the TEST database, so every check is about what was actually saved.
import pg from "pg";
import { W, apiAs, adminApi, apiFixture, bundle, patchMatch, state } from "./h.js";

if (/badat_football/.test(process.env.PGDATABASE || "")) throw new Error("refusing production DB");
export const db = new pg.Pool({
  host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, max: 4
});
export const q = async (sql, params = []) => (await db.query(sql, params)).rows;
export const one = async (sql, params = []) => (await q(sql, params))[0];

export const made = [];
export async function cleanup() {
  const a = await adminApi();
  while (made.length) await a("DELETE", `/api/admin/matches/${made.pop()}`, { confirm: true }, { raw: true });
}
export async function round(title, date, { teams = 2, size = 2, price = 30, open = true } = {}) {
  const m = await apiFixture({ title: `${title} ${date}`, date, teams, size, price, open });
  made.push(m.id);
  return m;
}
export async function setPlayer(p, fields) { await (await adminApi())("PATCH", `/api/admin/players/${p.id}`, fields); }
export async function oneTimers(list, credits = 0) {
  for (const p of list) {
    await setPlayer(p, { is_monthly_member: false });
    await q("UPDATE players SET credits = $2 WHERE id = $1", [p.id, credits]);
  }
  return list;
}
export async function register(m, p) { return (await apiAs(p.phone))("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true }); }
export async function cancel(m, p, reason = "לא יכול") { return (await apiAs(p.phone))("POST", `/api/matches/${m.id}/cancel`, { reason }, { raw: true }); }
export const regOf = (b, p) => b.registrations.find((r) => r.player_id === p.id);
export const seatedOf = (b) => b.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status));
export const reg = (matchId, p) => one("SELECT * FROM registrations WHERE match_id = $1 AND player_id = $2", [matchId, p.id]);
export const credits = async (p) => Number((await one("SELECT credits FROM players WHERE id = $1", [p.id])).credits);
export const member = async (p) => Boolean((await one("SELECT is_monthly_member FROM players WHERE id = $1", [p.id])).is_monthly_member);
/** In-app notices a player received, optionally of one kind / about one round. */
export async function notices(p, { kind, matchId, subscriptionId } = {}) {
  return q(
    `SELECT n.* FROM notification_recipients nr JOIN notification_log n ON n.id = nr.notification_id
     WHERE nr.player_id = $1 AND ($2::text IS NULL OR n.kind = $2) AND ($3::uuid IS NULL OR n.match_id = $3)
       AND ($4::uuid IS NULL OR n.subscription_id = $4) ORDER BY n.created_at`,
    [p.id, kind || null, matchId || null, subscriptionId || null]
  );
}
export const audits = (action, where = "", params = []) =>
  q(`SELECT * FROM audit_log WHERE org_id = $1 AND action = $2 ${where} ORDER BY created_at`, [W().org, action, ...params]);
export async function published(m, players) {
  for (const p of players) await register(m, p);
  await (await adminApi())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  return patchMatch(m.id, { status: "teams_published" });
}
export const teamsSnapshot = (b) => b.pitches.flatMap((p) => p.teams.map((t) => `${t.id}:${t.players.map((x) => x.id).sort().join(",")}`)).sort().join("|");
export const teamSizes = (b) => b.pitches.map((p) => p.teams.map((t) => t.players.length).sort((x, y) => y - x).join("·")).join(" | ");

/** Data invariants, checked after every scenario. */
export async function invariants(matchId, label) {
  const b = await bundle(matchId);
  const per = Number(b.match.players_per_team);
  const onTeams = b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id)));
  const out = new Set(b.registrations.filter((r) => !["attending", "payment_pending"].includes(r.status)).map((r) => r.player_id));
  const stray = onTeams.filter((id) => out.has(id)).length;
  const dup = onTeams.length - new Set(onTeams).size;
  const oversize = b.pitches.flatMap((p) => p.teams).filter((t) => t.players.length > per).length;
  const negative = (await q("SELECT COUNT(*)::int AS n FROM players WHERE org_id = $1 AND credits < 0", [W().org]))[0].n;
  state(`invariants · ${label}`, "ok", stray || dup || oversize || negative
    ? `stray on team ${stray}, duplicates ${dup}, oversize ${oversize}, negative credits ${negative}` : "ok");
}
