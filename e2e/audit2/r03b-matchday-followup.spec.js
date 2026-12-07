// R03b · Batch 3 follow-up (approved 2026-12-07): postponed twice, deadline
// changes, paid / credit players declining, capacity cuts (bumped back to
// standby), repeated promotions and demotions, cancelling after registration
// closes, automatic closing of reviews with nothing to decide, and D5
// sequential pitch filling with the bench. Persisted state is read from the
// test database; every scenario ends with data invariants.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, adminHome, bundle, patchMatch, login, sheet, state, shot, ticket, swipe } from "./h.js";
import { q, one, made, cleanup, round, setPlayer, oneTimers, register, cancel, regOf, seatedOf, reg, notices, audits, published, teamsSnapshot, teamSizes, invariants } from "./rh.js";

test.afterEach(cleanup);

async function postpone(m, { date, time = "20:00", reconfirm = true, deadline }) {
  const b = await bundle(m.id);
  return (await adminApi())("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: date, starts_at: time, location: b.match.location, reconfirm, deadline,
    expect: { match_date: b.match.match_date, starts_at: String(b.match.starts_at).slice(0, 5), location: b.match.location || "" }
  }, { raw: true });
}
const approve = async (regId) => (await adminApi())("PATCH", `/api/admin/registrations/${regId}`, { payment_confirmed: true });

test("postponed twice: confirmations reset, deadline moved, paid and credit players decline — money untouched", async () => {
  const m = await round("R03b", "2028-01-09");
  const [credit, cash, p3, p4] = await oneTimers(W().ones.slice(0, 4), 0);
  await q("UPDATE players SET credits = 1 WHERE id = $1", [credit.id]);
  for (const p of [credit, cash, p3, p4]) await register(m, p);
  await approve((await reg(m.id, cash)).id);
  state("R03b setup: credit seat paid by credit", "true/true", `${(await reg(m.id, credit)).payment_confirmed}/${(await reg(m.id, credit)).paid_with_credit}`);

  const d1 = new Date(Date.now() + 2 * 864e5).toISOString();
  state("R03b first postponement accepted", 200, (await postpone(m, { date: "2028-01-16", deadline: d1 })).status);
  for (const p of [credit, cash]) await (await apiAs(p.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: true });
  state("R03b after first postponement 2 confirmed", "confirmed,confirmed", [(await reg(m.id, credit)).reconfirm_state, (await reg(m.id, cash)).reconfirm_state].join());

  state("R03b second postponement accepted", 200, (await postpone(m, { date: "2028-01-23", deadline: d1 })).status);
  const states = await q("SELECT reconfirm_state FROM registrations WHERE match_id = $1 AND status IN ('attending','payment_pending','standby')", [m.id]);
  state("R03b second postponement asks everyone again (earlier confirmations reset)", "4 pending", `${states.filter((r) => r.reconfirm_state === "pending").length} pending`);
  for (const p of [credit, cash, p3, p4]) {
    state(`R03b ${p.name}: one 'postponed' notice per postponement`, 2, (await notices(p, { kind: "postponed", matchId: m.id })).length);
  }

  // The admin moves the deadline — twice with the same value (retry): one notice.
  const d2 = new Date(Date.now() + 3 * 864e5).toISOString();
  const a = await adminApi();
  await a("POST", `/api/admin/matches/${m.id}/reconfirm/deadline`, { deadline: d2 });
  await a("POST", `/api/admin/matches/${m.id}/reconfirm/deadline`, { deadline: d2 });
  const saved = await one("SELECT reconfirm_deadline FROM matches WHERE id = $1", [m.id]);
  state("R03b deadline moved and saved", new Date(d2).toISOString(), new Date(saved.reconfirm_deadline).toISOString());
  state("R03b deadline change: each waiting player told once", "1,1,1,1",
    (await Promise.all([credit, cash, p3, p4].map(async (p) => (await notices(p, { kind: "reconfirm_deadline", matchId: m.id })).length))).join());
  state("R03b deadline change keeps answers (still pending, nobody released)", 4, (await q("SELECT 1 FROM registrations WHERE match_id = $1 AND reconfirm_state = 'pending'", [m.id])).length);

  // Paid player and credit player decline the new date.
  for (const p of [cash, credit]) await (await apiAs(p.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: false });
  const rc = await reg(m.id, cash); const rk = await reg(m.id, credit);
  state("R03b paid player declines → out, payment kept, admin decides", "cancelled · paid · declined · open review",
    `${rc.status} · ${rc.payment_confirmed ? "paid" : "unpaid"} · ${rc.reconfirm_state} · ${rc.cancellation_review === null ? "open review" : rc.cancellation_review}`);
  state("R03b credit player declines → out, credit payment kept on the row, admin decides", "cancelled · credit · open review",
    `${rk.status} · ${rk.paid_with_credit && rk.payment_confirmed ? "credit" : "lost"} · ${rk.cancellation_review === null ? "open review" : rk.cancellation_review}`);
  state("R03b nobody refunded automatically (credit balance unchanged)", 0, Number((await one("SELECT credits FROM players WHERE id = $1", [credit.id])).credits));
  const pending = (await (await adminApi())("GET", "/api/admin")).pendingCancellations.filter((c) => c.match_id === m.id).map((c) => c.player_id).sort().join();
  state("R03b both declines wait in the admin's cancellation review", [cash.id, credit.id].sort().join(), pending);
  await invariants(m.id, "postponed twice");
});

test("capacity cut after payment: bumped to standby once, money and credit kept, ticket says so", async ({ page }) => {
  const m = await round("R03b", "2028-01-30", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(4, 10), 0);
  await q("UPDATE players SET credits = 1 WHERE id = $1", [ps[4].id]);
  for (const p of ps.slice(0, 4)) await register(m, p);
  for (const p of ps.slice(0, 4)) await approve((await reg(m.id, p)).id);
  // Teams being built; the admin opens a 2nd pitch and seats two more —
  // ps[4] pays with a credit, ps[5] in cash. 6 seated, all paid.
  await patchMatch(m.id, { status: "teams_draft" });
  const a0 = await adminApi();
  await patchMatch(m.id, { approved_pitch_count: 2 });
  for (const p of ps.slice(4, 6)) await a0("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: p.id, status: "attending" });
  await approve((await reg(m.id, ps[5])).id);
  state("R03b setup: 6 seated, credit seat paid by credit", "6 · true", `${seatedOf(await bundle(m.id)).length} · ${(await reg(m.id, ps[4])).paid_with_credit}`);
  // Capacity cut: back to one pitch (4 seats). Everyone is paid, so the
  // latest two lose their seats — one paid by credit, one in cash.
  await patchMatch(m.id, { approved_pitch_count: 1 });
  const b = await bundle(m.id);
  const bumped = ps.filter((p) => regOf(b, p).status === "standby");
  state("R03b capacity 6→4: the two latest bumped to standby", [ps[4].id, ps[5].id].sort().join(), bumped.map((p) => p.id).sort().join());
  const r2 = await reg(m.id, ps[4]);
  state("R03b bumped credit player keeps payment + credit marker", "true/true", `${r2.payment_confirmed}/${r2.paid_with_credit}`);
  state("R03b bumped cash player keeps the payment", true, (await reg(m.id, ps[5])).payment_confirmed);
  state("R03b credit balance unchanged by the bump", 0, Number((await one("SELECT credits FROM players WHERE id = $1", [ps[4].id])).credits));
  for (const p of bumped) state(`R03b ${p.name} told once about standby`, 1, (await notices(p, { kind: "demotion", matchId: m.id })).length);
  const note = (await notices(ps[4], { kind: "demotion", matchId: m.id }))[0];
  state("R03b demotion notice explains and mentions the kept credit", true, /המתנה/.test(note?.title || "") && /זיכוי/.test(note?.body || ""));

  // Refreshes, no-op saves and unrelated edits don't repeat the notice.
  const a = await adminApi();
  for (let i = 0; i < 3; i++) await a("GET", `/api/admin?matchId=${m.id}`);
  await a("PATCH", `/api/admin/matches/${m.id}`, {});
  await patchMatch(m.id, { banner: "עדכון" });
  for (const p of bumped) state(`R03b ${p.name} still exactly one demotion notice after refreshes`, 1, (await notices(p, { kind: "demotion", matchId: m.id })).length);

  await login(page, ps[4].phone);
  const text = await ticket(page).innerText();
  await shot(page, "r03b-bumped-ticket");
  state("R03b bumped player's ticket shows the waiting list and the credit", true, /המתנה/.test(text) && /זיכוי/.test(text));
  await invariants(m.id, "capacity cut");
});

// Before lineups, seat changes are told in-app at once but pushed only after
// a delay (QUEUE_PUSH_DELAY_MS, 4 s in the audit config); a change that flips
// back within that window is withdrawn — no "lost your seat / got it back"
// pair (decision of 2026-12-07). The history keeps every transition.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const queueKinds = async (p, m) => (await notices(p, { matchId: m.id })).map((n) => n.kind).filter((k) => ["promotion", "demotion"].includes(k));

test("before lineups: a seat lost and regained quickly sends nothing; a lasting change is told once, pushed later", async () => {
  const m = await round("R03b", "2028-02-06", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(10, 15), 0);
  for (const p of ps.slice(0, 4)) await register(m, p);
  state("R03b pitch full: 4 seated", 4, seatedOf(await bundle(m.id)).length);
  const pending = await notices(ps[1], { kind: "promotion", matchId: m.id });
  state("R03b seated notice written at once, push held back", "1 · delayed", `${pending.length} · ${pending[0]?.push_after && !pending[0]?.pushed_at ? "delayed" : "now"}`);
  // Someone cancels right away: the pitch is incomplete again.
  await cancel(m, ps[0]);
  state("R03b after one cancel nobody is seated (status always accurate)", 0, seatedOf(await bundle(m.id)).length);
  for (const p of ps.slice(1, 3)) state(`R03b ${p.name}: seated + unseated within the window → no notice left`, "", (await queueKinds(p, m)).join(","));
  // ps[3] filled the pitch with their own tap and saw the seat on screen (no
  // notice then) — so losing it is a real change for them, and they're told.
  state(`R03b ${ps[3].name}: saw the seat on screen, so the loss is told`, "demotion", (await queueKinds(ps[3], m)).join(","));
  const hist = await q("SELECT after_value FROM audit_log WHERE action = 'queue_status_changed' AND after_value->>'matchId' = $1 AND after_value->>'playerId' = $2 ORDER BY created_at", [m.id, ps[1].id]);
  state("R03b history keeps both transitions", "standby→payment_pending,payment_pending→standby", hist.map((h) => `${h.after_value.from}→${h.after_value.to}`).join(","));

  // The pitch fills again and stays full: told once, pushed after the delay.
  await register(m, ps[4]);
  await wait(6000);
  const told = await notices(ps[1], { kind: "promotion", matchId: m.id });
  state("R03b lasting seat: one notice, push sent after the delay", "1 · pushed", `${told.length} · ${told[0]?.pushed_at ? "pushed" : "not yet"}`);
  // Losing it again later (after the push went out) is a real change: told once.
  await cancel(m, ps[4]);
  state("R03b later seat loss is told", "promotion,demotion", (await queueKinds(ps[1], m)).join(","));
  state("R03b the player who cancelled gets no standby notice", 0, (await notices(ps[0], { kind: "demotion", matchId: m.id })).length);
  await invariants(m.id, "pitch dissolves and refills");
});

test("after lineups are published a seat change is pushed at once", async () => {
  const m = await round("R03b", "2028-02-08", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 6), 0);
  for (const p of ps.slice(0, 4)) await register(m, p);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { approved_pitch_count: 2 });
  const a = await adminApi();
  for (const p of ps.slice(4, 6)) await a("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: p.id, status: "attending" });
  await patchMatch(m.id, { status: "teams_published" });
  await patchMatch(m.id, { approved_pitch_count: 1 });
  const n = (await notices(ps[5], { kind: "demotion", matchId: m.id }))[0];
  state("R03b published lineups: seat loss told immediately (no delay)", "told · immediate", `${n ? "told" : "none"} · ${n && !n.push_after ? "immediate" : "delayed"}`);
  await invariants(m.id, "published seat loss");
});

test("cancelling after registration closed: allowed until games start; promotion and short-team alert follow", async ({ page }) => {
  const m = await round("R03b", "2028-02-13", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 6), 0);
  for (const p of ps.slice(0, 5)) await register(m, p);
  await patchMatch(m.id, { members_can_register: false, one_timers_can_register: false });
  const late = await (await apiAs(ps[5].phone))("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true });
  state("R03b closed registration still refuses new sign-ups", true, late.status >= 400);

  // A seated player cancels from the app while registration is closed.
  await login(page, ps[1].phone);
  const btn = ticket(page).getByRole("button", { name: "ביטול השתתפות" });
  state("R03b cancel button shown although registration is closed", true, await btn.isVisible().catch(() => false));
  await btn.click();
  const c = sheet(page);
  const consequences = await c.innerText();
  await shot(page, "r03b-cancel-closed");
  await swipe(page, c);
  await page.waitForTimeout(800);
  state("R03b consequences shown before cancelling", true, /המקום שלך|לבטל/.test(consequences));
  let b = await bundle(m.id);
  state("R03b player cancelled", "cancelled", regOf(b, ps[1]).status);
  state("R03b first in line promoted", "payment_pending", regOf(b, ps[4]).status);

  // After lineups are published: late cancel → staff told once, team short.
  await (await adminApi())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { status: "teams_published" });
  const r = await cancel(m, ps[2]);
  state("R03b late cancel after publication accepted", 200, r.status);
  state("R03b staff told once about the short team", 1, (await notices(W().admin, { kind: "late_cancel", matchId: m.id })).length);
  state("R03b admin sees the short team", true, ((await (await adminApi())("GET", `/api/admin?matchId=${m.id}`)).understaffedTeams || []).length > 0);

  // Games started → the player can't cancel; the admin still can.
  b = await bundle(m.id);
  const pitch = b.pitches[0];
  await (await adminApi())("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, teamAGoals: 0, teamBGoals: 0 });
  const seatedPlayer = seatedOf(await bundle(m.id))[0];
  const p = ps.find((x) => x.id === seatedPlayer.player_id);
  state("R03b after games started a player can't cancel", 409, (await cancel(m, p)).status);
  const adm = await (await adminApi())("PATCH", `/api/admin/registrations/${seatedPlayer.id}`, { status: "cancelled", cancellation_reason: "הוצא ע״י המנהל", cancellation_review: "הוסר ע״י המנהל" }, { raw: true });
  state("R03b … but the admin can remove them", 200, adm.status);
  await invariants(m.id, "cancel after close");
});

test("reviews with nothing to decide close themselves — money cases stay with the admin", async () => {
  const m = await round("R03b", "2028-02-20", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(6, 11), 0);
  const credit = ps[2];
  await q("UPDATE players SET credits = 1 WHERE id = $1", [credit.id]);
  for (const p of ps) await register(m, p);
  let b = await bundle(m.id);
  const standby = ps.find((p) => regOf(b, p).status === "standby");
  const unpaidSeat = ps.find((p) => regOf(b, p).status === "payment_pending");
  const paid = ps.find((p) => p !== unpaidSeat && regOf(b, p).status === "payment_pending");
  await approve(regOf(b, paid).id);
  // A member too.
  const mem = W().members[7];
  await setPlayer(mem, { is_monthly_member: true });
  await (await adminApi())("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: mem.id, status: "standby" });

  for (const p of [standby, unpaidSeat, paid, credit, mem]) await cancel(m, p);
  await cancel(m, standby); // repeated
  const rev = async (p) => (await reg(m.id, p)).cancellation_review;
  state("R03b unpaid standby (never asked to pay) → closed automatically", true, /נסגר אוטומטית/.test(await rev(standby) || ""));
  const auto = await audits("cancellation_auto_resolved", "AND entity_id = $3", [(await reg(m.id, standby)).id]);
  state("R03b automatic close is in the activity log once, with its reason", "1 · reason", `${auto.length} · ${auto[0]?.after_value?.reason ? "reason" : "none"}`);
  state("R03b unpaid seat that was asked to pay → stays for the admin (may have paid outside)", null, await rev(unpaidSeat));
  state("R03b paid player → stays for the admin", null, await rev(paid));
  state("R03b credit player → stays for the admin", null, await rev(credit));
  state("R03b member → stays for the admin", null, await rev(mem));
  const open = (await (await adminApi())("GET", "/api/admin")).pendingCancellations.filter((c) => c.match_id === m.id);
  state("R03b admin's review list: exactly the 4 money/membership cases", 4, open.length);
  await invariants(m.id, "auto-resolve");
});

// D5 (approved): pitches fill in order; leftovers wait on the bench.
const POOL = () => [...W().members, ...W().ones, W().admin2, W().assistant];
async function allocation(date, { pitches, teams, size, seated, seniors = 0 }) {
  const m = await round("D5", date, { teams, size, open: false });
  const a = await adminApi();
  await patchMatch(m.id, { status: "teams_draft" });
  for (let i = 0; i < pitches; i++) await a("POST", `/api/admin/matches/${m.id}/pitches`, {});
  const players = POOL().slice(0, seated);
  // Seniors (if any) are among the early registrants: players 6–9.
  await q("UPDATE players SET is_senior_pitch = (id = ANY($1::uuid[])) WHERE org_id = $2", [players.slice(5, 5 + seniors).map((p) => p.id), W().org]);
  for (const p of players) await a("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: p.id, status: "attending" });
  const r = await a("POST", `/api/admin/matches/${m.id}/autobalance`, {});
  return { m, players, b: r, bench: r.balance.bench };
}

test("D5 sequential filling: the documented examples, bench instead of thin teams", async () => {
  const rows = [
    { pitches: 1, teams: 3, size: 5, seated: 13, sizes: "5·4·4", bench: 0 },
    { pitches: 2, teams: 3, size: 5, seated: 25, sizes: "5·5·5 | 0·0·0", bench: 10 },
    { pitches: 2, teams: 3, size: 5, seated: 20, sizes: "5·5·5 | 0·0·0", bench: 5 },
    { pitches: 2, teams: 3, size: 5, seated: 17, sizes: "5·5·5 | 0·0·0", bench: 2 },
    { pitches: 2, teams: 2, size: 6, seated: 18, sizes: "6·6 | 0·0", bench: 6 },
    { pitches: 2, teams: 3, size: 4, seated: 14, sizes: "4·4·4 | 0·0·0", bench: 2 },
    { pitches: 2, teams: 2, size: 3, seated: 12, sizes: "3·3 | 3·3", bench: 0 }
  ];
  let day = 1;
  for (const row of rows) {
    const { m, players, b, bench } = await allocation(`2028-03-${String(day++).padStart(2, "0")}`, row);
    const label = `${row.pitches}×(${row.teams}×${row.size}) ${row.seated}`;
    state(`D5 ${label}: team sizes`, row.sizes, teamSizes(b));
    state(`D5 ${label}: on the bench`, row.bench, bench);
    const onTeams = new Set(b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id))));
    const benched = players.filter((p) => !onTeams.has(p.id));
    // The bench is not the waiting list: everyone keeps their seat and payment state.
    const statuses = benched.map((p) => regOf(b, p).status);
    state(`D5 ${label}: bench players keep their seat status`, true, statuses.every((s) => ["attending", "payment_pending"].includes(s)));
    // Who waits follows registration order: the latest registrants.
    state(`D5 ${label}: bench = the latest registrants`, players.slice(row.seated - row.bench).map((p) => p.id).sort().join(), benched.map((p) => p.id).sort().join());
    await invariants(m.id, `D5 ${label}`);
    await cleanup();
  }
});

test("D5 seniors fill the senior pitch first; the admin places the bench or opens an incomplete pitch", async () => {
  const { m, players, b } = await allocation("2028-03-20", { pitches: 2, teams: 3, size: 5, seated: 20, seniors: 4 });
  const senior = b.pitches.find((p) => p.is_senior) || b.pitches[0];
  const onSenior = new Set(senior.teams.flatMap((t) => t.players.map((x) => x.id)));
  state("D5 all 4 seniors on the first (senior) pitch", 4, players.slice(5, 9).filter((p) => onSenior.has(p.id)).length);
  const before = b.registrations.map((r) => `${r.player_id}:${r.status}:${r.payment_confirmed}`).sort().join();
  // The admin chooses: put the 5 on pitch 2 as an incomplete game.
  const placed = await (await adminApi())("POST", `/api/admin/matches/${m.id}/place-bench`, { newPitch: true });
  state("D5 'incomplete pitch' opens pitch 3 for the 5 on the bench → 2·2·1, nobody left", "5·5·5 | 0·0·0 | 2·2·1 · 0", `${teamSizes(placed)} · ${placed.balance.bench}`);
  state("D5 placing the bench doesn't touch pitch 1", teamsSnapshot({ pitches: [senior] }), teamsSnapshot({ pitches: [placed.pitches.find((p) => p.id === senior.id)] }));
  state("D5 registration and payment status unchanged by placement", before, placed.registrations.map((r) => `${r.player_id}:${r.status}:${r.payment_confirmed}`).sort().join());
  await q("UPDATE players SET is_senior_pitch = false WHERE org_id = $1", [W().org]);

  // Published lineups are never rebuilt silently.
  await patchMatch(m.id, { status: "teams_published" });
  const snap = teamsSnapshot(await bundle(m.id));
  const refused = await (await adminApi())("POST", `/api/admin/matches/${m.id}/autobalance`, {}, { raw: true });
  state("D5 re-balancing published lineups without consent is refused", 409, refused.status);
  state("D5 … and the published teams are unchanged", snap, teamsSnapshot(await bundle(m.id)));
  await invariants(m.id, "D5 seniors + bench");
});

test("D5 bench → new incomplete pitch, from the team builder", async ({ page }) => {
  const { m } = await allocation("2028-03-27", { pitches: 2, teams: 2, size: 3, seated: 9 });
  let b = await bundle(m.id);
  state("D5 two pitches of 6, 9 seated: 6 play, 3 on the bench", "3·3 | 0·0 · 3", `${teamSizes(b)} · ${seatedOf(b).length - 6}`);
  await adminHome(page);
  await page.getByRole("button", { name: /מגרשים וקבוצות/ }).click();
  const why = sheet(page).locator("#bench-why");
  const text = await why.innerText().catch(() => "");
  await shot(page, "d5-bench");
  state("D5 the bench says why players have no team", true, /בלי קבוצה/.test(text) && /מגרש/.test(text));
  await sheet(page).getByRole("button", { name: /^שיבוץ ב/ }).first().click();
  await page.waitForTimeout(1200);
  b = await bundle(m.id);
  state("D5 the admin places the bench on pitch 2 as an incomplete game", "3·3 | 2·1", teamSizes(b));
  state("D5 nobody left on the bench", 0, seatedOf(b).length - b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players)).length);
  await invariants(m.id, "D5 incomplete pitch");
});
