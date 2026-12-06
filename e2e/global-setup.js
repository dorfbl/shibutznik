// Seeds a fresh e2e club in the TEST database before each run.
//
// State left for the specs (read from e2e/.auth/world.json):
//   - club "מכבי בדיקות" (slug e2e-fc, join code E2E77), no fixtures yet
//   - 1 admin + 20 active players (first 8 monthly members) + 2 pending
//   - 1 registration question (enabled questionnaire)
// Everything else (fixture, queue, teams, games, results, subscription…) is
// built through the UI by the specs, in order.
import fs from "node:fs";
import pg from "pg";

export const PW = "E2e-pass1";
export const NAMES = ["דניאל כהן", "יואב לוי", "עומר מזרחי", "איתי פרץ", "נועם ביטון", "רועי אברהם", "אלון דהן", "תומר פרידמן",
  "עידו שפירא", "גיא מלכה", "אורי אזולאי", "ליאור חדד", "יונתן גבאי", "מתן אוחיון", "שחר רוזן", "בן עמר",
  "אריאל קליין", "דור סגל", "אלכסנדר בן־שושן", "קובי טל"];

export default async function globalSetup() {
  if (/badat_football/.test(process.env.PGDATABASE || "")) throw new Error("refusing production DB");
  const API = `http://127.0.0.1:${process.env.API_PORT || 3990}`;
  const db = new pg.Pool({
    host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE
  });
  const j = async (method, path, body, token) => {
    const r = await fetch(API + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const x = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(x)}`);
    return x;
  };

  await db.query("DELETE FROM organizations WHERE slug = 'e2e-fc'");
  // This suite's own phone range (+972 526 4xxxxx) — purge leftovers from earlier runs.
  await db.query("DELETE FROM players WHERE phone LIKE '+9725264%'");
  const org = (await db.query(
    "INSERT INTO organizations (name, slug, join_code) VALUES ('מכבי בדיקות', 'e2e-fc', 'E2E77') RETURNING id"
  )).rows[0].id;

  // Phones: 0526 + 6 digits — valid Israeli mobiles, unique to this suite.
  const phone = (i) => `0526${String(400000 + i * 211).padStart(6, "0")}`;
  const mk = async (fullName, i) => ({ ...(await j("POST", "/api/players", { fullName, phone: phone(i), password: PW, joinCode: "E2E77" })), phone: phone(i), name: fullName });

  const admin = await mk("שירן המנהלת", 99);
  await db.query("UPDATE players SET status='active', role='admin', is_monthly_member=true WHERE id=$1", [admin.id]);
  await db.query("UPDATE player_organizations SET status='active', role='admin', is_monthly_member=true WHERE player_id=$1 AND org_id=$2", [admin.id, org]);
  const at = (await j("POST", "/api/login", { phone: admin.phone, password: PW, orgSlug: "e2e-fc" })).token;

  const players = [];
  for (let i = 0; i < NAMES.length; i++) players.push(await mk(NAMES[i], i));
  for (let i = 0; i < players.length; i++) {
    await j("PATCH", `/api/admin/players/${players[i].id}`, {
      status: "active", attack: 6 + (i * 7) % 14, defense: 5 + (i * 5) % 14, fitness: 8 + (i * 3) % 12, is_monthly_member: i < 8
    }, at);
  }
  const pending = [await mk("ממתין ראשון", 50), await mk("ממתין שני", 51)];

  const world = {
    org, slug: "e2e-fc", joinCode: "E2E77", pw: PW,
    admin: { id: admin.id, phone: admin.phone, name: "שירן המנהלת" },
    players: players.map((p, i) => ({ id: p.id, phone: p.phone, name: p.name, member: i < 8 })),
    pending: pending.map((p) => ({ id: p.id, phone: p.phone, name: p.name })),
    newcomer: { phone: phone(77), name: "רון חדש" }
  };
  fs.mkdirSync(new URL("./.auth/", import.meta.url), { recursive: true });
  fs.writeFileSync(new URL("./.auth/world.json", import.meta.url), JSON.stringify(world, null, 2));
  await db.end();
}
