// A04 · Postpone after registration + payment + team publication; re-confirmation; cancellation after publication.
import { test, expect } from "@playwright/test";
import { W, login, flow, finding, shot, state, adminState, bundle, apiAs, ticket, sheet, swipe, adminHome, coverage, patchMatch } from "./h.js";

const snapshot = (b) => ({
  regs: b.registrations.map((r) => `${r.player_id}:${r.status}:${r.payment_confirmed}`).sort().join("|"),
  teams: b.pitches.flatMap((p) => p.teams.map((t) => `${t.id}:${t.players.map((x) => x.id).sort().join(",")}`)).sort().join("|")
});

test("publish lineups, then postpone the round (rain) — nothing else may change", async ({ page }) => {
  const a = await apiAs(W().admin.phone);
  let b = await bundle();
  await a("POST", `/api/admin/matches/${b.match.id}/autobalance`);
  await patchMatch(b.match.id, { status: "teams_published" });
  b = await bundle();
  const before = snapshot(b);
  await adminHome(page);
  const f = flow(page, "Admin · postpone a round (rain)", "experienced admin");
  // Since Batch 3 (D4) postponing is its own action ("דחייה"), with
  // reconfirmation on by default; the measured steps follow that flow.
  await f.tap(page.getByRole("button", { name: "דחייה" }), { sheet: true });
  const pp = page.locator(".sheet", { hasText: "תאריך חדש" });
  await f.type(pp.getByLabel("תאריך חדש"), "2026-12-10");
  await f.type(pp.getByLabel("שעה"), "21:30");
  await f.tap(pp.getByRole("button", { name: "דחיית המחזור" }));
  await page.waitForTimeout(1500);
  f.done();
  const after = await bundle();
  state("A04 postpone keeps every registration + payment flag", "unchanged", before.regs === snapshot(after).regs ? "unchanged" : "changed", before.regs === snapshot(after).regs);
  state("A04 postpone keeps the published teams", "unchanged", before.teams === snapshot(after).teams ? "unchanged" : "changed", before.teams === snapshot(after).teams);
  state("A04 new date/time saved", "2026-12-10 21:30", `${String(after.match.match_date).slice(0, 10)} ${after.match.starts_at.slice(0, 5)}`);
});

test("players learn about the postponement", async ({ page }) => {
  const b = await bundle();
  const me = [...W().members, ...W().ones].find((p) => p.id === b.pitches[0].teams[0].players[0].id);
  await login(page, me.phone);
  const t = await ticket(page).innerText();
  await shot(page, "a04-player-after-postpone");
  const day = await ticket(page).locator(".flip").first().getAttribute("aria-label");
  state("A04 player's ticket shows the new date", "10", day);
  const flagged = /נדחה|הועבר|שונה/.test(t);
  const boot = await (await apiAs(me.phone))("GET", "/api/bootstrap");
  const inbox = (boot.notifications || []).some((n) => /נדחה|הועבר/.test(`${n.title} ${n.body}`));
  state("A04 player is told the round moved (ticket badge or inbox)", "told", flagged || inbox ? "told" : "not told", flagged || inbox);
  if (!flagged && !inbox) finding({
    id: "N-D01", area: "Fixture · postponement", severity: "high", persona: "monthly member",
    title: "A postponed round changes date silently for players",
    steps: ["Players register, pay, lineups are published", "Admin changes the date/time (rain)", "Player opens the app"],
    expected: "Ticket shows 'נדחה ל־…' with the old date struck through, and an inbox notice is created even when no push is sent.",
    actual: "The ticket just shows the new date; no badge, no inbox message. The only notice path is the admin's push offer — which closes itself (baseline bug).",
    impact: "Players who checked the date earlier turn up on the old day; the admin has no record that anyone was informed.",
    fix: "Store 'rescheduled_from' and show it on the ticket; always write an inbox notification on reschedule.",
    shot: "shots/a04-player-after-postpone.png"
  });
});

test("re-collecting confirmations after a postponement", async ({ page }) => {
  await adminHome(page);
  const round = await page.locator("main").innerText();
  await page.locator("button.li", { hasText: "נרשמים ותור" }).click();
  const queue = await sheet(page).innerText();
  // Batch 3 wording: "אישורי הגעה למועד החדש" panel / "לבקש אישור הגעה מחדש".
  const has = /אישור מחדש|איפוס|לאשר שוב|reconfirm|אישורי הגעה למועד החדש|אישור הגעה מחדש/i.test(round + queue);
  coverage("Postponement", "Reset attendance confirmations and collect new ones", has ? "passed" : "blocked", has ? "" : "No such action exists in the UI or API.");
  if (!has) finding({
    id: "N-D02", area: "Fixture · postponement", severity: "medium", persona: "experienced admin",
    title: "No way to ask players to re-confirm after a date change",
    steps: ["Postpone a round with 15 confirmed players", "Look for a way to reset confirmations or ask 'still coming?'"],
    expected: "An action 'בקשו אישור מחדש' that moves everyone to 'ממתין לאישור' with a deadline, keeps payments, and frees seats of those who don't confirm.",
    actual: "Not available. The admin must message everyone outside the app and remove no-shows one by one in the queue.",
    impact: "After rain, the most common case in this club, the roster is unreliable until match day.",
    fix: "Add a 'reconfirm' state per registration + deadline; one swipe to request; auto-promote standby when the deadline passes."
  });
});

test("member cancels after lineups were published", async ({ page, browser }) => {
  const b = await bundle();
  const team = b.pitches[0].teams[0];
  const me = W().members.find((m) => team.players.some((p) => p.id === m.id)) || [...W().members, ...W().ones].find((p) => p.id === team.players[0].id);
  const firstStandby = b.registrations.filter((r) => r.status === "standby").sort((x, y) => new Date(x.requested_at) - new Date(y.requested_at))[0];
  await login(page, me.phone);
  // After the postponement above the player is first asked to reconfirm;
  // they confirm, then later cancel (the scenario under test).
  if (await page.locator("#reconfirm").isVisible().catch(() => false)) {
    await page.locator("#reconfirm").getByRole("button", { name: "מגיע" }).click();
    await page.waitForTimeout(1200);
  }
  await ticket(page).getByRole("button", { name: "ביטול השתתפות" }).click();
  const confirmText = await sheet(page).innerText();
  await shot(page, "a04-cancel-after-publish");
  await swipe(page, sheet(page));
  await page.waitForTimeout(1500);
  const after = await bundle();
  const stillOnTeam = after.pitches.some((p) => p.teams.some((t) => t.players.some((x) => x.id === me.id)));
  state("A04 cancelling after publication removes the player from the team", false, stillOnTeam);
  const sb = firstStandby ? after.registrations.find((r) => r.id === firstStandby.id)?.status : "standby";
  if (firstStandby) state("A04 no automatic promotion once teams exist (admin decides)", "standby", sb);
  if (/יעבור לבא בתור/.test(confirmText) && sb === "standby") finding({
    id: "N-D03", area: "Player · cancel", severity: "medium", persona: "monthly member",
    title: "The cancel confirm promises the seat goes to the next in line — after lineups it doesn't",
    steps: ["Lineups are published", "A player taps 'ביטול השתתפות'"],
    expected: "Copy matches the rule: 'ההרכבים כבר פורסמו — הקבוצה שלך תישאר חסרה עד שהמנהל יכניס מחליף'.",
    actual: `Confirm says "המקום שלך יעבור לבא בתור", but the standby player stays on standby and the team is now short (${team.color_name}).`,
    impact: "Players cancel late believing they've been replaced; nobody steps in.",
    fix: "Branch the copy on status ≥ teams_published, and notify the admin immediately (push) when a published team goes short.",
    shot: "shots/a04-cancel-after-publish.png"
  });
  // Admin sees the short team alert?
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const ap = await ctx.newPage();
  await adminHome(ap);
  const short = await ap.getByText("קבוצות חסרות").isVisible().catch(() => false);
  state("A04 admin sees the 'short team' alert", true, short);
  await shot(ap, "a04-admin-after-late-cancel", true);
  if (!short) finding({
    id: "N-D04", area: "Admin · alerts", severity: "high", persona: "experienced admin",
    title: "A team that goes short after lineups are published raises no alert",
    steps: ["Publish lineups", "A player on a team cancels from their phone", "Admin opens the round screen"],
    expected: "'קבוצות חסרות' alert with the team, plus the cancellation card, and a one-tap 'הכנס מהמתנה'.",
    actual: "No short-team alert on the round screen. The admin sees only the cancellation card (credit / no credit) and has to open the team builder to discover a team has 4.",
    impact: "Matches start 4 v 5; the standby player who could have come is never called.",
    fix: "Compute understaffed teams for published rounds and show the alert with a 'replace from standby' action.",
    shot: "shots/a04-admin-after-late-cancel.png"
  });
  await ctx.close();
});
