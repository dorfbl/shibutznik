// Audit 2 — fresh, isolated club in the TEST database (separate from the baseline suite).
//   club "הכוכבים של שלישי" (slug e2e2-fc, code TUE226), phones +972 5265xxxxx
//   2 admins · 1 assistant (stats_admin) · 8 monthly members · 16 one-timers · no fixtures
import fs from "node:fs";
import pg from "pg";

export const PW = "Audit2-pass";
const MEMBERS = ["אבי לוינסון", "בני גורן", "גל שמש", "דן אלמוג", "הראל צור", "ויקטור נס", "זיו ברק", "חן אדלר"];
const ONE = ["טל רז", "יגאל אור", "כפיר דגן", "לירון סער", "מאור כץ", "ניר שגב", "סהר בלום", "עמית פז",
  "פלג רוט", "צחי לב", "קרן מור", "רז נוי", "שגיא תם", "תום אילון", "אדם קדם", "ברק שחם"];

export default async function setup() {
  if (/badat_football/.test(process.env.PGDATABASE || "")) throw new Error("refusing production DB");
  const API = `http://127.0.0.1:${process.env.API_PORT}`;
  const db = new pg.Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE });
  const j = async (method, path, body, token) => {
    const r = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const x = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(x)}`);
    return x;
  };
  await db.query("DELETE FROM organizations WHERE slug = 'e2e2-fc'");
  await db.query("DELETE FROM players WHERE phone LIKE '+9725265%'");
  const org = (await db.query("INSERT INTO organizations (name, slug, join_code) VALUES ('הכוכבים של שלישי', 'e2e2-fc', 'TUE226') RETURNING id")).rows[0].id;
  const phone = (i) => `0526${String(500000 + i * 307).padStart(6, "0")}`;
  const mk = async (fullName, i) => ({ ...(await j("POST", "/api/players", { fullName, phone: phone(i), password: PW, joinCode: "TUE226" })), phone: phone(i), name: fullName });
  const promote = async (id, role) => {
    await db.query("UPDATE players SET status='active', role=$2, is_monthly_member=true WHERE id=$1", [id, role]);
    await db.query("UPDATE player_organizations SET status='active', role=$2, is_monthly_member=true WHERE player_id=$1 AND org_id=$3", [id, role, org]);
  };
  const admin = await mk("נועה המנהלת", 90); await promote(admin.id, "admin");
  const admin2 = await mk("עומרי סגן", 91); await promote(admin2.id, "admin");
  const at = (await j("POST", "/api/login", { phone: admin.phone, password: PW, orgSlug: "e2e2-fc" })).token;
  const assistant = await mk("יעל העוזרת", 92);
  await j("PATCH", `/api/admin/players/${assistant.id}`, { status: "active", role: "stats_admin", attack: 10, defense: 10, fitness: 10 }, at);
  const members = []; const ones = [];
  for (let i = 0; i < MEMBERS.length; i++) members.push(await mk(MEMBERS[i], i));
  for (let i = 0; i < ONE.length; i++) ones.push(await mk(ONE[i], 20 + i));
  for (const [k, p] of [...members, ...ones].entries()) {
    await j("PATCH", `/api/admin/players/${p.id}`, { status: "active", attack: 5 + (k * 7) % 15, defense: 5 + (k * 5) % 15, fitness: 6 + (k * 3) % 14, is_monthly_member: k < MEMBERS.length }, at);
  }
  // The club's payment links (fake https addresses on a reserved test
  // domain — nothing is ever charged). A real club configures these in
  // Club → Settings; several audit scenarios (N-G01) assume they exist.
  await j("PATCH", "/api/admin/settings/payment_link", { value: {
    url: "https://pay.example.test/round", days1: "https://pay.example.test/sub-1", days2: "https://pay.example.test/sub-2",
    days3: "https://pay.example.test/sub-3", days4: "https://pay.example.test/sub-4", days5: "https://pay.example.test/sub-5"
  } }, at);
  const pick = (p) => ({ id: p.id, phone: p.phone, name: p.name });
  const world = { org, slug: "e2e2-fc", joinCode: "TUE226", pw: PW, clubName: "הכוכבים של שלישי",
    admin: pick(admin), admin2: pick(admin2), assistant: pick(assistant), members: members.map(pick), ones: ones.map(pick) };
  fs.mkdirSync(new URL("../.auth/", import.meta.url), { recursive: true });
  fs.writeFileSync(new URL("../.auth/world2.json", import.meta.url), JSON.stringify(world, null, 2));
  for (const f of ["findings.json", "metrics.json", "state.json", "coverage.json"]) fs.rmSync(new URL(`../audit2-report/${f}`, import.meta.url), { force: true });
  await db.end();
}
