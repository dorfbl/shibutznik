// End-to-end scenario suite for the SQUADIO API.
//
// Runs against a live API instance + its database (NEVER point it at
// production — it creates orgs, players and fixtures). Usage:
//
//   API=http://localhost:3990 PGDATABASE=squadio_test PGHOST=... PGUSER=... PGPASSWORD=... \
//     node tests/scenarios.mjs
//
// The DB connection is used only to bootstrap: create a fresh org and promote
// its first admin. Everything else goes through the HTTP API, as the app does.
import pg from "pg";
import crypto from "node:crypto";

const API = process.env.API || "http://localhost:3990";
if (/badat_football/.test(process.env.PGDATABASE || "")) throw new Error("Refusing to run against the production database");
const db = new pg.Pool({
  host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE
});

const results = [];
const findings = [];
let section = "";
function suite(name) { section = name; console.log(`\n━━ ${name}`); }
function check(name, ok, detail = "") {
  results.push({ section, name, ok: Boolean(ok), detail });
  console.log(`${ok ? "  ✔" : "  ✘"} ${name}${!ok && detail ? `  →  ${detail}` : ""}`);
}
function finding(severity, text) { findings.push({ section, severity, text }); console.log(`  ⚑ [${severity}] ${text}`); }

async function api(method, path, body, token, extraHeaders = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, body: json };
}

const RUN = crypto.randomBytes(2).toString("hex");
let phoneSeq = Math.floor(Math.random() * 9000) + 1000;
const nextPhone = () => `0525${String((phoneSeq++ * 7919) % 1000000).padStart(6, "0")}`;
const PASSWORD = "Test1234!";

// ── state ─────────────────────────────────────────────────────
const org = {};
let admin;                // { id, token }
const P = [];             // players 1..N  (index 0 unused)
let match;                // current bundle (admin view)
const reg = (bundle, player) => bundle.registrations.find((row) => row.player_id === player.id);
const statusOf = (bundle, player) => reg(bundle, player)?.status;
const teamOf = (bundle, player) => bundle.pitches.flatMap((p) => p.teams).find((t) => t.players.some((x) => x.id === player.id));
const allTeams = (bundle) => bundle.pitches.flatMap((p) => p.teams);
const seatsHeld = (bundle) => bundle.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status)).length;
async function adminBundle() { return (await api("GET", "/api/admin", undefined, admin.token)).body; }
async function refresh() {
  const res = await api("PATCH", `/api/admin/matches/${match.match.id}`, {}, admin.token);
  match = res.body; return match;
}

async function login(phone) {
  const res = await api("POST", "/api/login", { phone, password: PASSWORD, orgSlug: org.slug });
  return res;
}

// ══════════════════════════════════════════════════════════════
async function main() {
  // ── bootstrap org + first admin (DB) ──
  org.slug = `test-${RUN}`;
  org.code = `T${RUN}`.toUpperCase();
  const { rows } = await db.query(
    "INSERT INTO organizations (name, slug, join_code) VALUES ($1, $2, $3) RETURNING id",
    [`Test Club ${RUN}`, org.slug, org.code]
  );
  org.id = rows[0].id;

  suite("1. Sign-up & approval");
  {
    let r = await api("POST", "/api/organizations/lookup", { joinCode: "NOPE-NOPE" });
    check("wrong join code → 404", r.status === 404, r.status);
    r = await api("POST", "/api/organizations/lookup", { joinCode: org.code.toLowerCase() });
    check("join code lookup is case-insensitive", r.status === 200 && r.body.organization.slug === org.slug, JSON.stringify(r.body));

    r = await api("POST", "/api/players", { fullName: "Bad Phone", phone: "0312345678", password: PASSWORD, joinCode: org.code });
    check("landline number rejected", r.status === 400, r.status);
    r = await api("POST", "/api/players", { fullName: "No Code", phone: nextPhone(), password: PASSWORD });
    check("signup without join code rejected", r.status === 400, r.status);

    const adminPhone = nextPhone();
    r = await api("POST", "/api/players", { fullName: "Admin Adi", phone: adminPhone, password: PASSWORD, joinCode: org.code });
    check("admin signs up (pending)", r.status === 201, JSON.stringify(r.body));
    const adminId = r.body.id;
    await db.query("UPDATE players SET status='active', role='admin' WHERE id=$1", [adminId]);
    await db.query("UPDATE player_organizations SET status='active', role='admin' WHERE player_id=$1", [adminId]);
    r = await login(adminPhone);
    check("admin logs in", r.status === 200 && r.body.token, JSON.stringify(r.body));
    admin = { id: adminId, token: r.body.token, phone: adminPhone };

    // 20 players
    for (let i = 1; i <= 24; i += 1) {
      const phone = nextPhone();
      r = await api("POST", "/api/players", { fullName: `Player ${String(i).padStart(2, "0")}`, phone, password: PASSWORD, joinCode: org.code });
      if (r.status !== 201) { check(`player ${i} signup`, false, JSON.stringify(r.body)); continue; }
      P[i] = { id: r.body.id, phone, name: `Player ${String(i).padStart(2, "0")}` };
    }
    check("24 players signed up", P.filter(Boolean).length === 24);

    r = await api("POST", "/api/players", { fullName: "Dup", phone: P[1].phone, password: PASSWORD, joinCode: org.code });
    check("duplicate phone in same org → 409", r.status === 409, r.status);

    r = await login(P[1].phone);
    check("pending player cannot log in", r.status === 401, r.status);

    for (let i = 1; i <= 24; i += 1) {
      const body = { status: "active", attack: 3 + (i % 7), defense: 2 + (i % 5), fitness: 4 + (i % 3) };
      if (i <= 6) body.is_monthly_member = true;
      r = await api("PATCH", `/api/admin/players/${P[i].id}`, body, admin.token);
      if (r.status !== 200) check(`approve player ${i}`, false, JSON.stringify(r.body));
    }
    for (let i = 1; i <= 24; i += 1) {
      r = await login(P[i].phone);
      P[i].token = r.body?.token;
    }
    check("all approved players log in", P.slice(1).every((p) => p.token));

    r = await api("GET", "/api/admin", undefined, P[1].token);
    check("player cannot open admin API", r.status === 403, r.status);
    r = await api("GET", "/api/bootstrap");
    check("bootstrap without token → 401", r.status === 401, r.status);
  }

  suite("2. Fixture registration queue (capacity 3 teams × 5 = 15)");
  {
    let r = await api("POST", "/api/admin/matches", { title: "Round 1", matchDate: "2026-12-13", startsAt: "21:30", location: "Pitch A", pitchCount: 0, teamsPerPitch: 3, playersPerTeam: 5, oneTimePrice: 39 }, admin.token);
    check("admin creates fixture (draft)", r.status === 201 && r.body.match.status === "draft", JSON.stringify(r.body).slice(0, 200));
    match = r.body;
    const mid = match.match.id;

    r = await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[1].token);
    check("registration closed → 400", r.status === 400, r.status);

    await api("PATCH", `/api/admin/matches/${mid}`, { members_can_register: true }, admin.token);
    r = await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[7].token);
    check("members-only: one-timer blocked (403)", r.status === 403, r.status);
    await api("PATCH", `/api/admin/matches/${mid}`, { one_timers_can_register: true }, admin.token);

    for (let i = 1; i <= 14; i += 1) {
      r = await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[i].token);
      if (r.status !== 200) check(`P${i} registers`, false, JSON.stringify(r.body));
    }
    await refresh();
    check("14 registered (< one full pitch) → everyone on standby", [1, 2, 3, 4, 5, 6, 7, 14].every((i) => statusOf(match, P[i]) === "standby"),
      P.slice(1, 15).map((p) => statusOf(match, p)).join(","));
    check("no pitch opened yet", match.pitches.length === 0, match.pitches.length);

    await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[15].token);
    await refresh();
    check("15th registration auto-opens a pitch", match.pitches.length === 1 && match.pitches[0].teams.length === 3, match.pitches.length);
    check("monthly members (P1-6) → attending", [1, 2, 3, 4, 5, 6].every((i) => statusOf(match, P[i]) === "attending"));
    check("one-timers (P7-15) → payment_pending (NOT PAID)", [7, 8, 9, 10, 11, 12, 13, 14, 15].every((i) => statusOf(match, P[i]) === "payment_pending"),
      [7, 15].map((i) => statusOf(match, P[i])).join(","));

    await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[16].token);
    await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[17].token);
    r = await api("POST", `/api/matches/${mid}/register`, { attending: false }, P[18].token);
    await refresh();
    check("P16, P17 overflow → standby", statusOf(match, P[16]) === "standby" && statusOf(match, P[17]) === "standby");
    check("'not attending' recorded as not_attending", statusOf(match, P[18]) === "not_attending", statusOf(match, P[18]));
    check("seats held = 15", seatsHeld(match) === 15, seatsHeld(match));

    // ─ payments ─
    r = await api("POST", `/api/admin/registrations/${reg(match, P[15]).id}/payment-link`, {}, admin.token);
    check("payment link with no link configured → 400", r.status === 400, r.status);
    r = await api("PATCH", "/api/admin/settings/payment_link", { value: { url: "http://insecure.example" } }, admin.token);
    check("non-https payment link rejected", r.status === 400, r.status);
    r = await api("PATCH", "/api/admin/settings/payment_link", { value: { url: "https://pay.example.com/one", days4: "https://pay.example.com/d4", days5: "https://pay.example.com/d5" } }, admin.token);
    check("payment links saved", r.status === 200, JSON.stringify(r.body));
    r = await api("POST", `/api/admin/registrations/${reg(match, P[1]).id}/payment-link`, {}, admin.token);
    check("payment link to a monthly member → 400", r.status === 400, r.status);
    r = await api("POST", `/api/admin/registrations/${reg(match, P[15]).id}/payment-link`, {}, admin.token);
    check("payment link requested for unpaid P15", r.status === 201, JSON.stringify(r.body));
    r = await api("GET", "/api/bootstrap", undefined, P[15].token);
    check("P15 home screen shows the fixture payment link", r.body.payment?.forMatch && r.body.payment.matchUrl === "https://pay.example.com/one", JSON.stringify(r.body.payment));
    r = await api("GET", "/api/bootstrap", undefined, P[14].token);
    check("P14 (no link sent) sees no payment card", r.body.payment === null, JSON.stringify(r.body.payment));
    r = await api("GET", "/api/bootstrap", undefined, P[15].token);
    check("player settings never include the payment link", !("payment_link" in (r.body.settings || {})));

    for (const i of [7, 9, 10, 11, 12, 13, 14, 15]) {
      await api("PATCH", `/api/admin/registrations/${reg(match, P[i]).id}`, { payment_confirmed: true }, admin.token);
    }
    await refresh();
    check("PAID one-timers → attending", [7, 9, 10, 11, 12, 13, 14, 15].every((i) => statusOf(match, P[i]) === "attending"));
    check("P8 still unpaid → payment_pending", statusOf(match, P[8]) === "payment_pending", statusOf(match, P[8]));
    r = await api("GET", "/api/bootstrap", undefined, P[15].token);
    check("P15 payment card gone once marked paid", r.body.payment === null, JSON.stringify(r.body.payment));

    // ─ cancellations ─
    r = await api("POST", `/api/matches/${mid}/cancel`, { reason: "injury" }, P[3].token);
    await refresh();
    check("P3 cancels → cancelled", statusOf(match, P[3]) === "cancelled", statusOf(match, P[3]));
    check("first standby (P16) promoted to payment_pending", statusOf(match, P[16]) === "payment_pending", statusOf(match, P[16]));
    check("P17 still standby", statusOf(match, P[17]) === "standby", statusOf(match, P[17]));
    check("seats held still 15", seatsHeld(match) === 15, seatsHeld(match));

    r = await api("POST", `/api/matches/${mid}/cancel`, { reason: "work" }, P[9].token);
    await refresh();
    check("paid P9 cancels → P17 promoted", statusOf(match, P[9]) === "cancelled" && statusOf(match, P[17]) === "payment_pending", `${statusOf(match, P[9])}/${statusOf(match, P[17])}`);

    // admin approves P9's cancellation with a credit (he already paid)
    r = await api("PATCH", `/api/admin/registrations/${reg(match, P[9]).id}`, { cancellation_review: "approved", credited: true }, admin.token);
    r = await api("PATCH", `/api/admin/registrations/${reg(match, P[9]).id}`, { cancellation_review: "approved", credited: true }, admin.token);
    let credits = (await db.query("SELECT credits FROM players WHERE id=$1", [P[9].id])).rows[0].credits;
    check("approved cancellation grants exactly one credit (no double-credit on retry)", credits === 1, credits);

    // P9 changes mind and re-registers, spending the credit
    r = await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[9].token);
    await refresh();
    credits = (await db.query("SELECT credits FROM players WHERE id=$1", [P[9].id])).rows[0].credits;
    check("re-registration spends the credit (paid, credits 0)", reg(match, P[9]).payment_confirmed === true && credits === 0, `paid=${reg(match, P[9]).payment_confirmed} credits=${credits}`);
    const held = seatsHeld(match);
    check("seats held never exceeds capacity (15) after paid late re-registration", held <= 15,
      `held=${held}: ` + [8, 9, 16, 17].map((i) => `P${i}=${statusOf(match, P[i])}`).join(" "));
    check("…players already holding a seat keep it; the late re-registrant waits on standby", statusOf(match, P[9]) === "standby" && statusOf(match, P[16]) === "payment_pending" && statusOf(match, P[17]) === "payment_pending");
    // a seat frees up → the paid standby player (P9) goes ahead of unpaid waiters
    await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[24].token);
    r = await api("POST", `/api/matches/${mid}/cancel`, { reason: "x" }, P[24].token);
    r = await api("POST", `/api/matches/${mid}/cancel`, { reason: "family" }, P[10].token);
    match = await refresh();
    check("a freed seat goes to the paid standby player first (P9 → attending)", statusOf(match, P[9]) === "attending" && seatsHeld(match) === 15, `P9=${statusOf(match, P[9])} held=${seatsHeld(match)}`);

    // admin reorder: move P17 to the front
    r = await api("PATCH", `/api/admin/matches/${mid}/registrations/reorder`, { registrationId: reg(match, P[17]).id, toIndex: 0 }, admin.token);
    check("admin can reorder the queue", r.status === 200, r.status);
    match = r.body;
  }

  suite("3. Player bundle privacy");
  {
    await api("PATCH", `/api/admin/matches/${match.match.id}`, { roster_published: true }, admin.token);
    const r = await api("GET", "/api/bootstrap", undefined, P[2].token);
    const am = r.body.activeMatch;
    check("player sees the published roster", Array.isArray(am?.roster) && am.roster.length > 0);
    check("roster hides membership/payment status from players", am.roster.every((row) => !("is_monthly_member" in row) && !("status" in row)));
    const others = (am.registrations || []).filter((row) => row.player_id !== P[2].id);
    const leaks = others.length && others.some((row) => row.player_phone || "payment_confirmed" in row || "is_monthly_member" in row);
    check("player bundle does NOT expose other players' phones / payment / membership", !leaks,
      leaks ? `registrations[] carries ${Object.keys(others[0]).filter((k) => /phone|payment|monthly|cancellation/.test(k)).join(", ")}` : "");
    check("…but the player still gets their own registration", (am.registrations || []).length === 1 && am.registrations[0].player_id === P[2].id);
    const other = await api("GET", `/api/matches/${match.match.id}/bundle`, undefined, P[5].token);
    check("…same for the per-fixture bundle", other.body.registrations.every((row) => row.player_id === P[5].id));
  }

  suite("4. Teams, swaps & standby substitutions (after kick-off)");
  {
    const mid = match.match.id;
    let r = await api("POST", `/api/admin/matches/${mid}/autobalance`, {}, admin.token);
    check("auto-balance builds teams", r.status === 200, JSON.stringify(r.body).slice(0, 200));
    match = r.body;
    check("status advanced to teams_draft", match.match.status === "teams_draft", match.match.status);
    const attending = match.registrations.filter((x) => ["attending", "payment_pending"].includes(x.status)).map((x) => x.player_id);
    const placed = allTeams(match).flatMap((t) => t.players.map((p) => p.id));
    check("every seat holder (paid or not) is on a team", attending.every((id) => placed.includes(id)), `${placed.length}/${attending.length}`);
    check("no team exceeds 5 players", allTeams(match).every((t) => t.players.length <= 5), allTeams(match).map((t) => t.players.length).join(","));
    check("there are unpaid seat holders in this run (so the above is meaningful)", match.registrations.some((x) => x.status === "payment_pending"));

    r = await api("PATCH", `/api/admin/matches/${mid}`, { status: "teams_published" }, admin.token);
    match = r.body;
    // a few late registrations so there is a standby bench to substitute from
    for (const i of [21, 22, 23]) await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[i].token);
    match = await refresh();
    check("late registrations after publish → standby bench", [21, 22, 23].every((i) => statusOf(match, P[i]) === "standby"), [21, 22, 23].map((i) => statusOf(match, P[i])).join());
    check("teams published", match.match.status === "teams_published");

    // swap two players on different teams
    const [tA, tB] = allTeams(match);
    const a = tA.players[0], b = tB.players[0];
    r = await api("POST", `/api/admin/matches/${mid}/swap-players`, { playerAId: a.id, playerBId: b.id }, admin.token);
    match = r.body;
    check("SWAP after start: A ↔ B change teams", teamOf(match, a).id === tB.id && teamOf(match, b).id === tA.id);
    check("team sizes unchanged by swap", allTeams(match).map((t) => t.players.length).join() === [tA, tB, allTeams(match)[2]].map((t) => t.players.length).join());

    // swap an on-team player with a standby player
    const standbyRow = match.registrations.find((x) => x.status === "standby");
    const onTeam = allTeams(match)[2].players[0];
    if (standbyRow) {
      const wasPaid = standbyRow.payment_confirmed;
      r = await api("POST", `/api/admin/matches/${mid}/swap-players`, { playerAId: onTeam.id, playerBId: standbyRow.player_id }, admin.token);
      match = r.body;
      const sb = { id: standbyRow.player_id };
      check("SWAP team-player ↔ standby: standby player takes the team spot", teamOf(match, sb)?.id === allTeams(match)[2].id);
      check("…outgoing player is now unassigned (pool)", !teamOf(match, onTeam));
      const outStatus = statusOf(match, onTeam);
      check("…outgoing player drops to standby", outStatus === "standby", `outgoing is '${outStatus}'`);
      const inStatus = statusOf(match, sb);
      check("…incoming player's seat reflects payment (paid → attending, unpaid → payment_pending)",
        inStatus === (wasPaid || reg(match, sb).is_monthly_member ? "attending" : "payment_pending"), inStatus);
    }

    // replace-with-standby (game-day replacement), outgoing removed
    match = await refresh();
    const sb2 = match.registrations.find((x) => x.status === "standby");
    const out = allTeams(match)[0].players[1];
    const outReg = reg(match, out);
    if (sb2 && outReg) {
      const outTeam = teamOf(match, out).id;
      r = await api("POST", `/api/admin/matches/${mid}/registrations/replace-with-standby`,
        { approvedRegistrationId: outReg.id, standbyRegistrationId: sb2.id, outgoingOutcome: "removed" }, admin.token);
      check("REPLACE approved player with standby → 200", r.status === 200, JSON.stringify(r.body).slice(0, 200));
      match = r.body;
      check("…outgoing removed (cancelled) and off the team", statusOf(match, out) === "cancelled" && !teamOf(match, out));
      const incoming = { id: sb2.player_id };
      check("…incoming player holds the seat", ["attending", "payment_pending"].includes(statusOf(match, incoming)), statusOf(match, incoming));
      const onSameTeam = teamOf(match, incoming)?.id === outTeam;
      check("…incoming player lands on the outgoing player's team", onSameTeam, teamOf(match, incoming) ? "different team" : "left unassigned in the pool");
    } else check("replace-with-standby (needs a standby player)", false, "no standby left");

    // insert a standby player straight onto a short team
    match = await refresh();
    let shortTeam = allTeams(match).find((t) => t.players.length < 5) || allTeams(match)[1];
    const r18 = await api("POST", `/api/admin/teams/${shortTeam.id}/players`, { playerId: P[18].id }, admin.token);
    match = r18.body;
    check("INSERT from outside the list onto a team → attending + placed", statusOf(match, P[18]) === "attending" && teamOf(match, P[18])?.id === shortTeam.id, statusOf(match, P[18]));

    // a player on a team cancels after teams are published
    const leaver = allTeams(match)[1].players.find((p) => p.id !== P[18].id);
    const standbyBefore = match.registrations.filter((x) => x.status === "standby").map((x) => x.player_id);
    r = await api("POST", `/api/matches/${mid}/cancel`, { reason: "sick" }, P.find((p) => p?.id === leaver.id).token);
    match = await refresh();
    check("CANCEL after teams published: player removed from the team", !teamOf(match, leaver) && statusOf(match, leaver) === "cancelled");
    const promoted = standbyBefore.filter((id) => statusOf(match, { id }) !== "standby");
    check("…no standby player is auto-promoted once teams exist (admin decides)", promoted.length === 0, `${promoted.length} promoted`);

    r = await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[19].token);
    match = await refresh();
    check("late registration after teams published → standby", statusOf(match, P[19]) === "standby", statusOf(match, P[19]));
  }

  suite("5. Rain — postponing the fixture");
  {
    const before = match;
    const r = await api("PATCH", `/api/admin/matches/${match.match.id}`, { match_date: "2026-12-20", starts_at: "20:00" }, admin.token);
    match = r.body;
    check("fixture moved to a new date/time", String(match.match.match_date).startsWith("2026-12-2") && String(match.match.starts_at).startsWith("20:00"), `${match.match.match_date} ${match.match.starts_at}`);
    check("registrations untouched by the date change", match.registrations.map((x) => x.status).join() === before.registrations.map((x) => x.status).join());
    check("teams untouched by the date change", allTeams(match).map((t) => t.players.length).join() === allTeams(before).map((t) => t.players.length).join());
    // the admin UI then offers this push to everyone registered
    const registered = match.registrations.filter((x) => ["attending", "payment_pending", "standby"].includes(x.status)).length;
    const n = await api("POST", "/api/admin/notifications/send", {
      audienceType: "match", audienceParams: { matchId: match.match.id }, audienceLabel: "הרשומים למחזור",
      title: "Round 1 נדחה", body: "המחזור הועבר ל־20/12 בשעה 20:00"
    }, admin.token);
    check("reschedule notice reaches everyone registered", n.status < 300 && (n.body.recipientCount ?? n.body.recipients ?? registered) === registered, JSON.stringify(n.body));
    const stillIn = P.find((p) => p && ["attending", "payment_pending", "standby"].includes(statusOf(match, p)));
    const inbox = await api("GET", "/api/bootstrap", undefined, stillIn.token);
    check("…and lands in the player's in-app notifications", inbox.body.notifications.some((x) => /נדחה/.test(x.title)));
  }

  suite("6. Live scores — games, goals, assists, own goals, ties");
  {
    const mid = match.match.id;
    const pitch = match.pitches[0];
    const [t1, t2, t3] = pitch.teams;
    const playerOn = (team) => P.find((p) => p && team.players.some((x) => x.id === p.id));
    const p1 = playerOn(t1);
    const t1Players = t1.players.map((x) => x.id), t2Players = t2.players.map((x) => x.id);
    const outsider = P.find((p) => p && !allTeams(match).some((t) => t.players.some((x) => x.id === p.id)));

    let r = await api("POST", `/api/pitches/${pitch.id}/games`, { teamAId: t1.id, teamBId: t2.id }, outsider.token);
    check("player NOT on the pitch cannot record results", r.status === 403, r.status);

    r = await api("POST", `/api/pitches/${pitch.id}/games`, { teamAId: t1.id, teamBId: t1.id }, p1.token);
    check("same team twice rejected", r.status === 400, r.status);
    r = await api("POST", `/api/pitches/${pitch.id}/games`, { teamAId: t1.id, teamBId: t2.id }, p1.token);
    check("player on the pitch starts game 1 (live)", r.status === 201, JSON.stringify(r.body));
    const g1 = r.body.game;

    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { scorerId: t1Players[0], assistId: t1Players[1] }, p1.token);
    check("goal + assist recorded, live score 1-0", r.status === 201 && r.body.game.team_a_goals === 1 && r.body.game.team_b_goals === 0, JSON.stringify(r.body.game));
    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { scorerId: t1Players[0], assistId: t1Players[0] }, p1.token);
    check("self-assist rejected", r.status === 400, r.status);
    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { scorerId: P[20].id }, p1.token);
    check("scorer not in either team rejected", r.status === 400, r.status);
    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { ownGoal: true, teamId: t2.id }, p1.token);
    check("own goal credited to the opposing side → 1-1", r.body.game?.team_b_goals === 1 && r.body.goal?.scorer_id === null, JSON.stringify(r.body));
    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { ownGoal: true, teamId: t3.id }, p1.token);
    check("own goal for a team not in this game rejected", r.status === 400, r.status);
    const wrong = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { scorerId: t2Players[0] }, p1.token);
    check("t2 scores → 1-2", wrong.body.game?.team_b_goals === 2, JSON.stringify(wrong.body.game));
    r = await api("DELETE", `/api/pitches/${pitch.id}/games/${g1.id}/goals/${wrong.body.goal.id}`, undefined, p1.token);
    check("deleting a goal recomputes the score → 1-1", r.body.game?.team_a_goals === 1 && r.body.game?.team_b_goals === 1, JSON.stringify(r.body.game));
    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { scorerId: t1Players[2], assistId: t1Players[0] }, p1.token);
    check("t1 winner → 2-1", r.body.game?.team_a_goals === 2 && r.body.game?.team_b_goals === 1);

    // player bundle must not leak live results before publish
    r = await api("GET", "/api/bootstrap", undefined, P[2].token);
    check("live results hidden from players' bundle before publish", (r.body.activeMatch?.games || []).length === 0 && (r.body.activeMatch?.goals || []).length === 0);
    r = await api("GET", `/api/pitches/${pitch.id}/games`, undefined, p1.token);
    check("…but visible on the pitch's own live screen", r.body.games?.length === 1);

    // game 2 — a tie, decided on penalties
    r = await api("POST", `/api/admin/pitches/${pitch.id}/games`, {
      teamAId: t2.id, teamBId: t3.id, teamAGoals: 1, teamBGoals: 1, endedBy: "penalties",
      events: [{ teamId: t2.id, scorerId: t2Players[1] }, { teamId: t3.id, scorerId: t3.players[0].id, assistId: t3.players[1].id }]
    }, admin.token);
    check("admin records a 1-1 tie", r.status === 200, JSON.stringify(r.body).slice(0, 200));
    match = r.body;
    const g2 = match.games.find((g) => g.team_a_id === t2.id && g.team_b_id === t3.id);
    const st = (team) => match.pitches[0].teams.find((t) => t.id === team.id).stats;
    check("tie gives each side 1 point", st(t2).points === 1 && st(t3).points === 1, `${st(t2).points}/${st(t3).points}`);
    r = await api("PATCH", `/api/admin/games/${g2.id}`, { penaltyWinnerId: t3.id }, admin.token);
    match = r.body;
    check("TIE WON BY PENALTIES: t3 wins the shoot-out → 2 pts, t2 1 pt", st(t3).points === 2 && st(t2).points === 1, `${st(t2).points}/${st(t3).points}`);
    check("…scoreline stays 1-1 (still a draw on W-D-L)", match.games.find((g) => g.id === g2.id).team_a_goals === 1 && st(t3).wins === 0);
    r = await api("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: t1.id, teamBId: t2.id, teamAGoals: 2, teamBGoals: 1, penaltyWinnerId: t2.id }, admin.token);
    check("penalty winner on a non-draw is rejected", r.status === 400, r.status);
    r = await api("PATCH", `/api/admin/games/${g2.id}`, { teamAGoals: 2 }, admin.token);
    check("editing the score so it's no longer a draw clears the shoot-out winner", r.body.games.find((g) => g.id === g2.id).penalty_winner_id === null);
    r = await api("PATCH", `/api/admin/games/${g2.id}`, { teamAGoals: 1, penaltyWinnerId: t3.id }, admin.token);
    match = r.body;

    // live: players settle a 0-0 on penalties from the pitch screen
    r = await api("POST", `/api/pitches/${pitch.id}/games`, { teamAId: t2.id, teamBId: t1.id }, p1.token);
    const gLive = r.body.game;
    r = await api("PATCH", `/api/pitches/${pitch.id}/games/${gLive.id}`, { penaltyWinnerId: t3.id }, p1.token);
    check("live: shoot-out winner must be one of the two teams", r.status === 400, r.status);
    r = await api("PATCH", `/api/pitches/${pitch.id}/games/${gLive.id}`, { penaltyWinnerId: t1.id }, outsider.token);
    check("live: a player not on the pitch can't set it", r.status === 403, r.status);
    r = await api("PATCH", `/api/pitches/${pitch.id}/games/${gLive.id}`, { penaltyWinnerId: t1.id }, p1.token);
    check("live: 0-0 decided on penalties (t1)", r.status === 200 && r.body.game.penalty_winner_id === t1.id, JSON.stringify(r.body));
    r = await api("POST", `/api/pitches/${pitch.id}/games/${gLive.id}/goals`, { scorerId: t2Players[0] }, p1.token);
    check("live: a goal that breaks the tie clears the shoot-out winner", r.body.game.penalty_winner_id === null, JSON.stringify(r.body.game));
    r = await api("DELETE", `/api/pitches/${pitch.id}/games/${gLive.id}`, undefined, p1.token);

    // game 3 — admin, regular win, then edit the score
    r = await api("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: t1.id, teamBId: t3.id, teamAGoals: 0, teamBGoals: 2, endedBy: "two_goals" }, admin.token);
    match = r.body;
    const g3 = match.games.find((g) => g.team_a_id === t1.id && g.team_b_id === t3.id);
    r = await api("PATCH", `/api/admin/games/${g3.id}`, { teamAGoals: 3, teamBGoals: 2 }, admin.token);
    match = r.body;
    check("admin edits a score after the fact (0-2 → 3-2)", match.games.find((g) => g.id === g3.id).team_a_goals === 3);
    check("standings: t1 6 pts (2 W), t3 2 pts (pens), t2 1 pt", st(t1).points === 6 && st(t3).points === 2 && st(t2).points === 1, `${st(t1).points}/${st(t2).points}/${st(t3).points}`);
    check("t3 ranked above t2 thanks to the shoot-out", match.pitches[0].standings.map((t) => t.id).indexOf(t3.id) < match.pitches[0].standings.map((t) => t.id).indexOf(t2.id));
    const ranked = match.pitches[0].standings.map((t) => t.id);
    check("t1 ranked first", ranked[0] === t1.id);

    // finish → player entry locked
    await api("PATCH", `/api/admin/matches/${mid}`, { status: "finished" }, admin.token);
    r = await api("POST", `/api/pitches/${pitch.id}/games/${g1.id}/goals`, { scorerId: t1Players[0] }, p1.token);
    check("after 'finished', players can no longer change results", r.status === 403, r.status);
    r = await api("POST", `/api/matches/${mid}/cancel`, {}, p1.token);
    check("after 'finished', cancelling is blocked", r.status === 400, r.status);

    // standouts
    r = await api("POST", `/api/admin/matches/${mid}/standouts`, { standouts: t1Players.slice(0, 3).map((playerId) => ({ playerId })) }, admin.token);
    check("standouts need exactly 5", r.status === 400, r.status);
    const five = [...t1Players, ...t2Players].slice(0, 5).map((playerId) => ({ playerId, reason: "great" }));
    r = await api("POST", `/api/admin/matches/${mid}/standouts`, { standouts: five }, admin.token);
    check("5 standouts saved", r.status === 200 && r.body.standouts.length === 5);

    // publish stats
    await api("PATCH", `/api/admin/matches/${mid}`, { status: "stats_published" }, admin.token);
    r = await api("GET", `/api/matches/${mid}/bundle`, undefined, P[2].token);
    check("after publish, players see games, goals & standings", r.body.games?.length === 3 && r.body.goals?.length >= 4 && r.body.pitches[0].standings.length === 3, `games=${r.body.games?.length} goals=${r.body.goals?.length}`);

    r = await api("GET", `/api/players/${t1Players[0]}/stats`, undefined, P[2].token);
    check("scorer stats: 1 goal, 1 assist, 1 appearance", r.body.totals.goals === 1 && r.body.totals.assists === 1 && r.body.totals.appearances === 1, JSON.stringify(r.body.totals));
    r = await api("GET", `/api/players/${t1Players[1]}/stats`, undefined, P[2].token);
    check("assister stats: 0 goals, 1 assist", r.body.totals.goals === 0 && r.body.totals.assists === 1, JSON.stringify(r.body.totals));
    const ogTotal = (await db.query("SELECT COUNT(*)::int c FROM goal_events WHERE own_goal AND scorer_id IS NULL AND org_id=$1", [org.id])).rows[0].c;
    check("own goal is credited to no player", ogTotal === 1, ogTotal);

    r = await api("POST", `/api/matches/${mid}/register`, { attending: true }, P[20].token);
    check("registering for a finished fixture is blocked", r.status === 400, r.status);
  }

  suite("7. Monthly subscription — rain changes the days");
  {
    let r = await api("POST", "/api/admin/subscriptions", { year: 2027, month: 1, pricePerMatch: 40 }, admin.token);
    check("January 2027 subscription created with every Sunday", r.status === 201 && r.body.match_dates.length === 5, JSON.stringify(r.body.match_dates));
    const sub = r.body;
    r = await api("POST", `/api/subscriptions/${sub.id}/signup`, {}, P[19].token);
    check("signup to an unpublished month blocked", r.status === 400, r.status);
    r = await api("POST", `/api/admin/subscriptions/${sub.id}/publish`, {}, admin.token);
    check("month published", r.status === 200, r.status);
    for (const i of [19, 20]) await api("POST", `/api/subscriptions/${sub.id}/signup`, {}, P[i].token);
    r = await api("GET", "/api/bootstrap", undefined, P[20].token);
    check("player sees the open month, total ₪200", r.body.subscription?.total_price === 200, JSON.stringify(r.body.subscription));

    let s = (await api("GET", `/api/admin?subscriptionId=${sub.id}`, undefined, admin.token)).body.subscription;
    const signupOf = (i) => s.signups.find((x) => x.player_id === P[i].id);
    const creditsOf = async (i) => (await db.query("SELECT credits FROM players WHERE id=$1", [P[i].id])).rows[0].credits;
    // P19 holds one credit going in → it should be spent by this payment
    await api("PATCH", `/api/admin/players/${P[19].id}`, { credits: 1 }, admin.token);
    r = await api("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${signupOf(19).id}`, { paid: true }, admin.token);
    s = r.body;
    const p19 = await api("GET", "/api/bootstrap", undefined, P[19].token);
    check("PAID subscription → player becomes a monthly member", p19.body.user.is_monthly_member === true);
    check("…the credit that discounted the month is spent (1 → 0), paid ₪160", (await creditsOf(19)) === 0 && signupOf(19).credits_used === 1, `credits=${await creditsOf(19)}`);
    r = await api("POST", `/api/subscriptions/${sub.id}/cancel-signup`, {}, P[19].token);
    check("paid subscriber can't self-cancel", r.status === 400, r.status);

    // RAIN: Jan 10 washed out → remove the day
    const rainy = sub.match_dates.filter((d) => d !== "2027-01-10");
    r = await api("PATCH", `/api/admin/subscriptions/${sub.id}`, { matchDates: rainy }, admin.token);
    s = r.body;
    check("RAIN: day removed → total ₪160", s.total_price === 160, s.total_price);
    check("…unpaid subscriber now owes ₪160", signupOf(20).amount_due === 160, signupOf(20).amount_due);
    check("…already-paid subscriber gets 1 rain credit for the lost day", (await creditsOf(19)) === 1 && signupOf(19).rain_credits === 1, `credits=${await creditsOf(19)}`);
    r = await api("PATCH", `/api/admin/subscriptions/${sub.id}`, { matchDates: rainy }, admin.token);
    check("…re-saving the same dates never credits twice", (await creditsOf(19)) === 1, await creditsOf(19));

    // replacement day added
    r = await api("PATCH", `/api/admin/subscriptions/${sub.id}`, { matchDates: [...rainy, "2027-01-13"].sort() }, admin.token);
    s = r.body;
    check("replacement day added → back to 5 days / ₪200", s.total_price === 200 && s.match_dates.length === 5, s.total_price);
    check("…and the unspent rain credit is taken back", (await creditsOf(19)) === 0 && signupOf(19).rain_credits === 0, `credits=${await creditsOf(19)}`);
    // two days rained out, the player spends one credit, then one replacement day is added
    const twoGone = s.match_dates.filter((d) => !["2027-01-17", "2027-01-24"].includes(d));
    await api("PATCH", `/api/admin/subscriptions/${sub.id}`, { matchDates: twoGone }, admin.token);
    check("two rained-out days → 2 credits", (await creditsOf(19)) === 2, await creditsOf(19));
    await db.query("UPDATE players SET credits = credits - 1 WHERE id = $1", [P[19].id]); // spent one
    r = await api("PATCH", `/api/admin/subscriptions/${sub.id}`, { matchDates: [...twoGone, "2027-01-27"].sort() }, admin.token);
    s = r.body;
    check("one replacement day takes back only an unspent credit (never negative)", (await creditsOf(19)) === 0 && signupOf(19).rain_credits === 1, `credits=${await creditsOf(19)} rain=${signupOf(19).rain_credits}`);
    r = await api("PATCH", `/api/admin/subscriptions/${sub.id}`, { matchDates: [...twoGone, "2027-01-27", "2027-01-30"].sort() }, admin.token);
    s = r.body;

    r = await api("POST", `/api/admin/subscriptions/${sub.id}/signups/${signupOf(20).id}/payment-link`, {}, admin.token);
    check("subscription payment link picks the 5-day link", r.status === 201, JSON.stringify(r.body));
    r = await api("GET", "/api/bootstrap", undefined, P[20].token);
    check("P20 home screen shows the 5-day link", r.body.payment?.subscriptionUrl === "https://pay.example.com/d5", JSON.stringify(r.body.payment));

    r = await api("POST", `/api/subscriptions/${sub.id}/cancel-signup`, {}, P[20].token);
    check("unpaid subscriber can cancel signup", r.status === 200, r.status);

    // Next month published → January non-payers lose membership
    r = await api("POST", "/api/admin/subscriptions", { year: 2027, month: 2, pricePerMatch: 40 }, admin.token);
    r = await api("POST", `/api/admin/subscriptions/${r.body.id}/publish`, {}, admin.token);
    const stillMember = (await db.query("SELECT is_monthly_member FROM players WHERE id=$1", [P[19].id])).rows[0].is_monthly_member;
    const p1Member = (await db.query("SELECT is_monthly_member FROM players WHERE id=$1", [P[1].id])).rows[0].is_monthly_member;
    check("publishing February keeps January payers as members", stillMember === true);
    check("…and resets members who didn't pay January", p1Member === false && r.body.resetCount >= 6, `resetCount=${r.body.resetCount}`);
  }

  suite("8. Cross-organization isolation");
  {
    const { rows } = await db.query("INSERT INTO organizations (name, slug, join_code) VALUES ($1,$2,$3) RETURNING id", [`Other ${RUN}`, `other-${RUN}`, `O${RUN}`.toUpperCase()]);
    const phone = nextPhone();
    const s = await api("POST", "/api/players", { fullName: "Other Admin", phone, password: PASSWORD, joinCode: `O${RUN}` });
    await db.query("UPDATE players SET status='active', role='admin' WHERE id=$1", [s.body.id]);
    await db.query("UPDATE player_organizations SET status='active', role='admin' WHERE player_id=$1", [s.body.id]);
    const other = (await api("POST", "/api/login", { phone, password: PASSWORD, orgSlug: `other-${RUN}` })).body.token;
    let r = await api("PATCH", `/api/admin/registrations/${reg(match, P[2]).id}`, { status: "cancelled" }, other);
    check("other club's admin can't touch our registrations", r.status === 404, r.status);
    r = await api("PATCH", `/api/admin/matches/${match.match.id}`, { title: "hacked" }, other);
    check("…nor our fixtures", r.status === 404, r.status);
    r = await api("GET", "/api/admin", undefined, admin.token, { "x-org-id": rows[0].id });
    check("x-org-id header can't switch into a club you're not in", r.status === 200 && !(r.body.players || []).some((p) => p.full_name === "Other Admin"));
  }
}

let credits;
main()
  .catch((error) => { console.error(error); check("suite crashed", false, error.message); })
  .finally(async () => {
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed, ${findings.length} findings`);
    if (process.env.REPORT) {
      const fs = await import("node:fs");
      fs.writeFileSync(process.env.REPORT, JSON.stringify({ results, findings }, null, 2));
    }
    await db.end();
    process.exitCode = failed.length ? 1 : 0;
  });
