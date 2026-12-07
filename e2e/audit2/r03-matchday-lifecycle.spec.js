// R03 · Remediation batch 3 — registration, standby, cancellation, replacement, postponement.
// Each test builds its own round through the API (and deletes it afterwards),
// reads every important result back from the server, and finishes with an
// invariant check: nobody out of the round holds a team place, no team is
// over size, seats never exceed capacity.
import { test, expect } from "@playwright/test";
import { W, apiAs, adminApi, apiFixture, bundle, patchMatch, login, adminHome, sheet, toast, state, shot, ticket, swipe } from "./h.js";

const made = [];
test.afterEach(async () => {
  const a = await adminApi();
  while (made.length) await a("DELETE", `/api/admin/matches/${made.pop()}`, { confirm: true }, { raw: true });
});
async function round(date, { teams = 2, size = 2, price = 30 } = {}) {
  const m = await apiFixture({ title: `R03 ${date}`, date, teams, size, price });
  made.push(m.id);
  return m;
}
async function setPlayer(p, fields) { await (await adminApi())("PATCH", `/api/admin/players/${p.id}`, fields); }
async function oneTimers(list, credits = 0) { for (const p of list) await setPlayer(p, { is_monthly_member: false, credits }); return list; }
async function register(m, p) { return (await apiAs(p.phone))("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true }); }
const regOf = (b, p) => b.registrations.find((r) => r.player_id === p.id);
const seatedOf = (b) => b.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status));
async function inbox(p, matchId, kind) {
  const boot = await (await apiAs(p.phone))("GET", "/api/bootstrap");
  return (boot.notifications || []).filter((n) => n.match_id === matchId && (!kind || n.kind === kind));
}
async function staffInbox(matchId, kind) { return inbox(W().admin, matchId, kind); }
async function published(m, players) {
  for (const p of players) await register(m, p);
  const a = await adminApi();
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  return patchMatch(m.id, { status: "teams_published" });
}
const teamsSnapshot = (b) => b.pitches.flatMap((p) => p.teams.map((t) => `${t.id}:${t.players.map((x) => x.id).sort().join(",")}`)).sort().join("|");

/** Data invariants, checked after every scenario. */
async function invariants(matchId, label) {
  const b = await bundle(matchId);
  const per = Number(b.match.players_per_team);
  const onTeams = b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id)));
  const out = new Set(b.registrations.filter((r) => !["attending", "payment_pending"].includes(r.status)).map((r) => r.player_id));
  const strayOnTeam = onTeams.filter((id) => out.has(id)).length;
  const dupOnTeams = onTeams.length - new Set(onTeams).size;
  const oversize = b.pitches.flatMap((p) => p.teams).filter((t) => t.players.length > per).length;
  const capacity = Number(b.match.teams_per_pitch) * per * Math.max(1, b.pitches.length);
  const seats = seatedOf(b).length;
  state(`R03 invariants · ${label}`, "ok", strayOnTeam || dupOnTeams || oversize || seats > capacity
    ? `stray on team ${strayOnTeam}, duplicates ${dupOnTeams}, oversize teams ${oversize}, seats ${seats}/${capacity}` : "ok");
}

test("last seat: two players race for it — exactly the capacity is seated", async () => {
  const m = await round("2027-11-07");
  const ps = await oneTimers(W().ones.slice(0, 5), 0);
  for (const p of ps.slice(0, 3)) await register(m, p);
  // 4th and 5th register at the same moment: one completes the pitch, one waits.
  await Promise.all(ps.slice(3, 5).map((p) => register(m, p)));
  const b = await bundle(m.id);
  state("R03 race for the last seat → 4 seated, 1 standby, 1 pitch", "4 · 1 · 1",
    `${seatedOf(b).length} · ${b.registrations.filter((r) => r.status === "standby").length} · ${b.pitches.length}`);
  await invariants(m.id, "last seat race");
});

test("standby promotion after a cancellation: promoted once, told once, payment step clear", async () => {
  const m = await round("2027-11-14");
  const ps = await oneTimers(W().ones.slice(0, 5), 0);
  for (const p of ps) await register(m, p);
  const waiting = ps[4];
  state("R03 setup: 5th player waits", "standby", regOf(await bundle(m.id), waiting).status);
  // A seated player cancels — twice (double tap / retry).
  const leaver = await apiAs(ps[0].phone);
  await Promise.all([1, 2].map(() => leaver("POST", `/api/matches/${m.id}/cancel`, { reason: "חולה" }, { raw: true })));
  const b = await bundle(m.id);
  state("R03 cancel → first in line promoted to payment step", "payment_pending", regOf(b, waiting).status);
  // Admin screens refreshing many times must not create more notices.
  const a = await adminApi();
  for (let i = 0; i < 3; i++) await a("GET", `/api/admin?matchId=${m.id}`);
  const notes = await inbox(waiting, m.id, "promotion");
  state("R03 promotion notice exists exactly once", 1, notes.length);
  state("R03 promotion notice says payment is needed and how much", true, /לשלם 30/.test(notes[0]?.body || ""));
  // Before lineups a cancellation is routine: no staff alert, one cancelled row.
  state("R03 the leaver's double cancel → one cancelled row, no staff alert before lineups", "cancelled · 1 row · 0 alerts",
    `${regOf(b, ps[0]).status} · ${b.registrations.filter((r) => r.player_id === ps[0].id).length} row · ${(await staffInbox(m.id, "late_cancel")).length} alerts`);
  await invariants(m.id, "promotion after cancel");
});

test("admin screens are read-only: refreshing never changes registrations; manual standby sticks", async () => {
  const m = await round("2027-11-21");
  const ps = await oneTimers(W().ones.slice(0, 4), 1); // credits → paid → 'ready' players
  for (const p of ps) await register(m, p);
  const a = await adminApi();
  const target = regOf(await bundle(m.id), ps[1]);
  await a("POST", `/api/admin/registrations/${target.id}/standby`);
  const snap = (b) => b.registrations.map((r) => `${r.id}:${r.status}:${r.payment_confirmed}:${r.held_on_standby}`).sort().join("|");
  const before = snap(await bundle(m.id));
  for (let i = 0; i < 4; i++) await a("GET", `/api/admin?matchId=${m.id}`);
  await (await apiAs(W().admin2.phone))("GET", `/api/admin?matchId=${m.id}`);
  const after = snap(await bundle(m.id));
  state("R03 five admin refreshes change nothing", "unchanged", before === after ? "unchanged" : "changed");
  state("R03 paid player moved to standby stays there, payment kept", "standby · paid · held",
    `${regOf(await bundle(m.id), ps[1]).status} · ${regOf(await bundle(m.id), ps[1]).payment_confirmed ? "paid" : "unpaid"} · ${regOf(await bundle(m.id), ps[1]).held_on_standby ? "held" : "not held"}`);
  await invariants(m.id, "read-only refresh");
});

test("cancellations show the admin what was paid: unpaid, paid, credit, subscriber; one credit per review", async () => {
  const m = await round("2027-11-28", { teams: 2, size: 3 });
  const [unpaid, paid, credit] = await oneTimers(W().ones.slice(0, 3), 0);
  const member = W().members[2];
  await setPlayer(member, { is_monthly_member: true });
  await setPlayer(credit, { credits: 1 });
  for (const p of [unpaid, paid, credit, member]) await register(m, p);
  const a = await adminApi();
  await a("PATCH", `/api/admin/registrations/${regOf(await bundle(m.id), paid).id}`, { payment_confirmed: true });
  for (const p of [unpaid, paid, credit, member]) await (await apiAs(p.phone))("POST", `/api/matches/${m.id}/cancel`, { reason: "בדיקה" });
  const cards = (await a("GET", "/api/admin")).pendingCancellations.filter((c) => c.match_id === m.id);
  const card = (p) => cards.find((c) => c.player_id === p.id) || {};
  const label = (c) => (c.is_monthly_member ? "מנוי" : c.paid_with_credit ? "זיכוי" : c.payment_confirmed ? "שילם" : "לא שילם");
  state("R03 cancellation cards carry payment state", "לא שילם · שילם · זיכוי · מנוי",
    [unpaid, paid, credit, member].map((p) => label(card(p))).join(" · "));
  // Two admins grant a credit for the same cancellation at once → one credit.
  const credits0 = Number((await a("GET", "/api/admin")).players.find((x) => x.id === paid.id).credits);
  await Promise.all([a, await apiAs(W().admin2.phone)].map((api) => api("PATCH", `/api/admin/registrations/${card(paid).id}`, { cancellation_review: "אושר זיכוי", credited: true }, { raw: true })));
  const credits1 = Number((await a("GET", "/api/admin")).players.find((x) => x.id === paid.id).credits);
  state("R03 two admins approve the same credit at once → +1", 1, credits1 - credits0);
  await invariants(m.id, "cancellations");
});

test("after lineups: a late cancel alerts staff once, the team is filled from standby, other teams untouched", async () => {
  const m = await round("2027-12-05", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 6), 1);
  await published(m, ps.slice(0, 4));
  for (const p of ps.slice(4, 6)) await register(m, p); // two wait
  let b = await bundle(m.id);
  const leaverTeam = b.pitches[0].teams.find((t) => t.players.length);
  const leaver = ps.find((p) => p.id === leaverTeam.players[0].id);
  const otherTeams = () => teamsSnapshot({ pitches: [{ teams: b.pitches[0].teams.filter((t) => t.id !== leaverTeam.id) }] });
  const othersBefore = otherTeams();
  await Promise.all([1, 2].map(async () => (await apiAs(leaver.phone))("POST", `/api/matches/${m.id}/cancel`, { reason: "פציעה" }, { raw: true })));
  const short = (await (await adminApi())("GET", `/api/admin?matchId=${m.id}`)).understaffedTeams.map((t) => t.team_id);
  state("R03 late cancel → that team listed as short", true, short.includes(leaverTeam.id));
  const alerts = await staffInbox(m.id, "late_cancel");
  state("R03 staff told once, naming the team", "1 · names team", `${alerts.length} · ${alerts[0]?.title?.includes(leaverTeam.color_name) ? "names team" : alerts[0]?.title}`);
  b = await bundle(m.id);
  state("R03 no automatic promotion once teams exist", "standby,standby",
    ps.slice(4, 6).map((p) => regOf(b, p).status).join(","));
  // Two admins fill the same gap at the same moment with different players.
  const [w1, w2] = ps.slice(4, 6).map((p) => regOf(b, p));
  const [r1, r2] = await Promise.all([[await adminApi(), w1], [await apiAs(W().admin2.phone), w2]].map(([api, w]) =>
    api("POST", `/api/admin/teams/${leaverTeam.id}/fill`, { registrationId: w.id }, { raw: true })));
  b = await bundle(m.id);
  const team = b.pitches[0].teams.find((t) => t.id === leaverTeam.id);
  state("R03 concurrent fills: one wins, the other gets 409 team_full", "200 + 409 team_full",
    [r1, r2].map((r) => (r.status === 409 ? `409 ${r.body?.code}` : r.status)).sort().join(" + "));
  state("R03 the short team is full again, not over", 2, team.players.length);
  b = await bundle(m.id);
  state("R03 other teams unchanged by the fill", othersBefore, teamsSnapshot({ pitches: [{ teams: b.pitches[0].teams.filter((t) => t.id !== leaverTeam.id) }] }));
  const filler = [w1, w2].find((w) => team.players.some((x) => x.id === w.player_id));
  const fillerPlayer = ps.find((p) => p.id === filler.player_id);
  const notes = await inbox(fillerPlayer, m.id, "lineup_change");
  state("R03 the incoming player is told their team, once", "1 · names team", `${notes.length} · ${notes[0]?.body?.includes(team.color_name) ? "names team" : notes[0]?.body}`);
  state("R03 incoming player holds a seat (paid with credit → attending)", "attending", regOf(b, fillerPlayer).status);
  // Retrying the same fill can't add the player twice.
  const retry = await (await adminApi())("POST", `/api/admin/teams/${leaverTeam.id}/fill`, { registrationId: filler.id }, { raw: true });
  state("R03 retried fill → 409, no duplicate", 409, retry.status);
  await invariants(m.id, "late cancel + fill");
});

test("after games start: players can't cancel themselves; the admin still can", async () => {
  const m = await round("2027-12-12", { teams: 2, size: 1 });
  const ps = await oneTimers(W().ones.slice(0, 2), 1);
  const b = await published(m, ps);
  const [A, B] = b.pitches[0].teams;
  const recorder = await apiAs(ps[0].phone);
  await recorder("POST", `/api/pitches/${b.pitches[0].id}/games`, { teamAId: A.id, teamBId: B.id, afterGameId: null });
  const self = await (await apiAs(ps[1].phone))("POST", `/api/matches/${m.id}/cancel`, { reason: "הולך" }, { raw: true });
  state("R03 self-cancel after games started → 409 with a Hebrew reason", "409 games_started", `${self.status} ${self.body?.code}`);
  expect(self.body?.error).toMatch(/המשחקים כבר התחילו/);
  const r = regOf(await bundle(m.id), ps[1]);
  const admin = await (await adminApi())("PATCH", `/api/admin/registrations/${r.id}`, { status: "cancelled", cancellation_reason: "עזב באמצע" }, { raw: true });
  state("R03 admin override still cancels", "200 · cancelled", `${admin.status} · ${regOf(await bundle(m.id), ps[1]).status}`);
  await invariants(m.id, "cancel after start");
});

test("postpone before lineups with reconfirmation: notices, confirm, decline, release one, release all — money untouched", async () => {
  const m = await round("2027-12-19", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 6), 1); // all pay with a credit
  for (const p of ps) await register(m, p);
  const a = await adminApi();
  const money = async () => {
    const b = await bundle(m.id); const st = await a("GET", "/api/admin");
    return ps.map((p) => `${regOf(b, p).payment_confirmed}/${regOf(b, p).paid_with_credit}/${st.players.find((x) => x.id === p.id).credits}`).join("|");
  };
  const moneyBefore = await money();
  const seen = (await bundle(m.id)).match;
  const deadline = new Date(Date.now() - 60_000).toISOString(); // already passed: nothing may happen on its own
  const res = await a("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2027-12-20", starts_at: "21:00", location: "אולם ב", reconfirm: true, deadline,
    expect: { match_date: seen.match_date, starts_at: seen.starts_at.slice(0, 5), location: seen.location }
  }, { raw: true });
  state("R03 postpone → 200", 200, res.status);
  // The same postpone sent again from the old view is refused, not applied twice.
  const again = await a("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2027-12-21", starts_at: "21:00", location: "אולם ג", reconfirm: true,
    expect: { match_date: seen.match_date, starts_at: seen.starts_at.slice(0, 5), location: seen.location }
  }, { raw: true });
  state("R03 a second postpone from a stale view → 409", 409, again.status);
  let b = await bundle(m.id);
  state("R03 new date/place saved, old kept for display", "2027-12-20 21:00 אולם ב · was 2027-12-19",
    `${String(b.match.match_date).slice(0, 10) === "2027-12-20" || new Date(b.match.match_date).getDate() === 20 ? "2027-12-20" : b.match.match_date} ${b.match.starts_at.slice(0, 5)} ${b.match.location} · was ${new Date(b.match.previous_match_date).getDate() === 19 ? "2027-12-19" : b.match.previous_match_date}`);
  state("R03 everyone registered asked to reconfirm", "6 pending", `${b.registrations.filter((r) => r.reconfirm_state === "pending").length} pending`);
  const notices = await Promise.all(ps.map((p) => inbox(p, m.id, "postponed")));
  state("R03 every registered player got one in-app notice with old and new date", "6 × 1",
    `${notices.filter((n) => n.length === 1 && /היה: 19\.12/.test(n[0].body) && /עכשיו: 20\.12/.test(n[0].body)).length} × 1`);
  state("R03 payments and credits untouched by the postponement", moneyBefore, await money());
  // The deadline has passed — the server must not release anyone by itself.
  for (let i = 0; i < 2; i++) await a("GET", `/api/admin?matchId=${m.id}`);
  b = await bundle(m.id);
  state("R03 past deadline → still nobody released automatically", 6, b.registrations.filter((r) => r.reconfirm_state === "pending").length);
  // Player 0 confirms (twice), player 1 declines (twice).
  await Promise.all([1, 2].map(async () => (await apiAs(ps[0].phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: true }, { raw: true })));
  await Promise.all([1, 2].map(async () => (await apiAs(ps[1].phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: false }, { raw: true })));
  b = await bundle(m.id);
  state("R03 confirm → confirmed; decline → cancelled + declined, payment kept on the row", "confirmed · cancelled/declined/paid",
    `${regOf(b, ps[0]).reconfirm_state} · ${regOf(b, ps[1]).status}/${regOf(b, ps[1]).reconfirm_state}/${regOf(b, ps[1]).payment_confirmed ? "paid" : "unpaid"}`);
  const decl = (await a("GET", "/api/admin")).pendingCancellations.find((c) => c.player_id === ps[1].id && c.match_id === m.id);
  state("R03 the decline lands in the admin's review, marked as caused by the date", "declined · paid with credit", `${decl?.reconfirm_state} · ${decl?.paid_with_credit ? "paid with credit" : "?"}`);
  // Admin confirms one on the phone, releases one, then releases the rest.
  await a("PATCH", `/api/admin/registrations/${regOf(b, ps[2]).id}`, { reconfirm_state: "confirmed" });
  await a("POST", `/api/admin/matches/${m.id}/reconfirm/release`, { registrationIds: [regOf(b, ps[3]).id] });
  const [x, y] = await Promise.all([a, await apiAs(W().admin2.phone)].map((api) => api("POST", `/api/admin/matches/${m.id}/reconfirm/release`, { all: true }, { raw: true })));
  b = await bundle(m.id);
  state("R03 bulk release by two admins at once releases each player once", "2 released in total",
    `${(x.body?.released || 0) + (y.body?.released || 0)} released in total`);
  state("R03 final states", "confirmed,declined,confirmed,declined,declined,declined",
    ps.map((p) => regOf(b, p).reconfirm_state).join(","));
  const releasedNotes = await Promise.all(ps.slice(3).map((p) => inbox(p, m.id, "reconfirm_declined")));
  state("R03 each released player told once", "1,1,1", releasedNotes.map((n) => n.length).join(","));
  state("R03 still paid on every released row (no automatic refund)", "true,true,true",
    ps.slice(3).map((p) => String(regOf(b, p).payment_confirmed)).join(","));
  await invariants(m.id, "postpone + reconfirm");
});

test("postpone after lineups: teams kept; a team member declining leaves the team short and alerts staff", async () => {
  const m = await round("2027-12-26", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 4), 1);
  let b = await published(m, ps);
  const teamsBefore = teamsSnapshot(b);
  const seen = b.match;
  const a = await adminApi();
  await a("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2027-12-27", starts_at: seen.starts_at.slice(0, 5), location: seen.location, reconfirm: true,
    expect: { match_date: seen.match_date, starts_at: seen.starts_at.slice(0, 5), location: seen.location }
  });
  b = await bundle(m.id);
  state("R03 postponing after lineups keeps every team", teamsBefore, teamsSnapshot(b));
  const decliner = ps.find((p) => b.pitches[0].teams[0].players.some((x) => x.id === p.id));
  await (await apiAs(decliner.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: false });
  const st = await a("GET", `/api/admin?matchId=${m.id}`);
  state("R03 decline by a team member → that team short", true, st.understaffedTeams.some((t) => t.team_id === b.pitches[0].teams[0].id));
  state("R03 staff alerted once", 1, (await staffInbox(m.id, "late_cancel")).length);
  await invariants(m.id, "postpone after lineups");
});

test("UI: player sees the postponement, reconfirms on the ticket; admin sees counts and the short team", async ({ page, browser }) => {
  const m = await round("2028-01-02", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 4), 1);
  let b = await published(m, ps);
  const seen = b.match;
  await (await adminApi())("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2028-01-03", starts_at: "20:00", location: seen.location, reconfirm: true,
    deadline: new Date(Date.now() + 86400000).toISOString(),
    expect: { match_date: seen.match_date, starts_at: seen.starts_at.slice(0, 5), location: seen.location }
  });
  await login(page, ps[0].phone);
  await expect(ticket(page)).toContainText("המחזור נדחה");
  await expect(page.locator("#reconfirm")).toBeVisible();
  await shot(page, "r03-ticket-postponed");
  await page.locator("#reconfirm").getByRole("button", { name: "מגיע" }).click();
  await toast(page, "אישרת הגעה");
  state("R03 UI: tapping 'מגיע' on the ticket saves confirmed", "confirmed", regOf(await bundle(m.id), ps[0]).reconfirm_state);
  // A team member declines in the API; the admin's round screen shows counts and the short team.
  b = await bundle(m.id);
  const decliner = ps.find((p) => p.id !== ps[0].id && b.pitches[0].teams.some((t) => t.players.some((x) => x.id === p.id)));
  await (await apiAs(decliner.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: false });
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const ap = await ctx.newPage();
  await adminHome(ap);
  await expect(ap.locator("#reconfirmations")).toContainText("אישרו 1");
  await expect(ap.locator("#reconfirmations")).toContainText("לא מגיעים 1");
  await expect(ap.locator("#short-teams")).toBeVisible();
  const shortTop = await ap.locator("#short-teams").boundingBox();
  state("R03 UI: the short-team card is near the top of the round screen (no long scroll)", true, Boolean(shortTop && shortTop.y < 844));
  await shot(ap, "r03-admin-short-and-reconfirm", true);
  await ctx.close();
});

test("UI: admin fills a short team from standby in two taps; postpone sheet opens from the edit sheet and stays open", async ({ page }) => {
  const m = await round("2028-01-09", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 5), 1);
  let b = await published(m, ps.slice(0, 4));
  await register(m, ps[4]);
  b = await bundle(m.id);
  const leaver = ps.find((p) => b.pitches[0].teams[0].players.some((x) => x.id === p.id));
  await (await apiAs(leaver.phone))("POST", `/api/matches/${m.id}/cancel`, { reason: "פציעה" });
  await adminHome(page);
  await page.locator("#short-teams").getByRole("button", { name: "השלמה מהמתנה" }).click();
  await page.locator(".sheet", { hasText: "מי נכנס?" }).getByRole("button", { name: new RegExp(ps[4].name) }).click();
  await toast(page, "נכנס ל");
  b = await bundle(m.id);
  state("R03 UI: fill from standby put the player on the short team", true, b.pitches[0].teams[0].players.some((x) => x.id === ps[4].id));
  await expect(page.locator("#short-teams")).toHaveCount(0);
  // Edit sheet with registrants → date change goes through the postpone sheet (opened right after the edit sheet closes).
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  await sheet(page).getByText("שינוי מועד או מקום נעשה דרך").click();
  const pp = page.locator(".sheet", { hasText: "תאריך חדש" });
  await expect(pp).toBeVisible();
  await page.waitForTimeout(1500);
  state("R03 UI: postpone sheet still open 1.5 s after the edit sheet handed over (A1-12 pattern)", true, await pp.isVisible());
  await pp.getByLabel("תאריך חדש").fill("2028-01-10");
  await pp.getByRole("button", { name: "דחיית המחזור" }).click();
  await toast(page, "המחזור נדחה");
  b = await bundle(m.id);
  state("R03 UI: postponed through the sheet, reconfirmation asked by default", "10 · pending",
    `${new Date(b.match.match_date).getDate()} · ${regOf(b, ps[1]).reconfirm_state || regOf(b, ps[0]).reconfirm_state}`);
  await invariants(m.id, "UI fill + postpone");
});

test("UI: cancel confirm explains the money; new round can open registration at once (N-A01)", async ({ page }) => {
  const m = await round("2028-01-16", { teams: 2, size: 2 });
  const [p] = await oneTimers([W().ones[7]], 1);
  await register(m, p);
  await login(page, p.phone);
  await ticket(page).getByRole("button", { name: "ביטול השתתפות" }).click();
  const text = await page.locator(".sheet", { hasText: "לבטל את ההגעה?" }).innerText();
  await shot(page, "r03-cancel-consequences");
  state("R03 credit-paid player is told the credit doesn't come back automatically", true, /שילמת בזיכוי/.test(text) && /המנהל יחליט/.test(text));
  await page.locator(".sheet", { hasText: "לבטל את ההגעה?" }).getByRole("button", { name: "לא עכשיו" }).click();
  // Admin: create a round with registration opened from the creation sheet.
  await adminHome(page);
  await page.locator(".hscroll .kpi", { hasText: "מחזור חדש" }).click();
  await sheet(page).getByLabel("שם המחזור").fill("R03 פתוח מיד");
  await sheet(page).getByLabel("תאריך").fill("2028-02-06");
  await sheet(page).getByRole("switch").filter({ hasText: "שחקנים חד־פעמיים" }).click();
  await sheet(page).getByRole("button", { name: "פתיחת המחזור" }).click();
  await page.waitForTimeout(1200);
  const created = (await (await adminApi())("GET", "/api/admin")).fixtures.find((f) => f.title === "R03 פתוח מיד");
  if (created) made.push(created.id);
  state("R03 new round created with one-timer registration open, members closed", "open · closed",
    `${created?.one_timers_can_register ? "open" : "closed"} · ${created?.members_can_register ? "open" : "closed"}`);
});
