// R04b · Batch 4 follow-up (decisions of 2026-12-07): open months without a
// payment deadline, the classic app pointing to the new app (/) for financial flows,
// "ממתין לאישור תשלום" wording, and senior/registration-order conflicts.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, adminHome, bundle, patchMatch, sheet, state, shot } from "./h.js";
import { q, one, made, cleanup, round, oneTimers, register, cancel, reg, member, notices, teamSizes } from "./rh.js";

test.afterEach(cleanup);
const admin = () => adminApi();

test("open month without a deadline: warned, affected shown, deadline set without changing anyone", async ({ page }) => {
  for (const p of W().members.slice(0, 3)) await (await admin())("PATCH", `/api/admin/players/${p.id}`, { is_monthly_member: true });
  const sub = await (await admin())("POST", "/api/admin/subscriptions", { year: 2028, month: 9, pricePerMatch: 40 });
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  // A month published before deadlines existed (as in production today).
  await q("UPDATE monthly_subscriptions SET payment_deadline = NULL WHERE id = $1", [sub.id]);
  await q("DELETE FROM notification_log WHERE subscription_id = $1", [sub.id]);
  const flags = JSON.stringify(await q("SELECT id, is_monthly_member FROM players WHERE org_id = $1 ORDER BY id", [W().org]));
  await adminHome(page);
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "מנוי" }).click();
  await page.locator(".hscroll .kpi", { hasText: "ספטמבר 2028" }).click();
  const warn = page.locator("#sub-no-deadline");
  state("R04b month without deadline: warning shown", true, await warn.isVisible().catch(() => false));
  await shot(page, "r04b-no-deadline");
  await warn.getByRole("button", { name: "קביעת מועד לתשלום" }).click();
  const s = page.locator(".sheet", { hasText: "מועד אחרון לתשלום" });
  await s.getByText("אף אחד לא מאבד מנוי עכשיו", { exact: false }).waitFor();
  const text = await s.innerText();
  state("R04b affected subscribers listed before confirming", true, text.includes(W().members[0].name));
  state("R04b a past deadline is refused (no immediate change-over)", 400,
    (await (await admin())("PATCH", `/api/admin/subscriptions/${sub.id}`, { paymentDeadline: new Date(Date.now() - 6e4).toISOString() }, { raw: true })).status);
  await s.getByRole("button", { name: "קביעת המועד" }).click();
  await page.waitForTimeout(1000);
  const saved = await one("SELECT payment_deadline, transition_at FROM monthly_subscriptions WHERE id = $1", [sub.id]);
  state("R04b deadline saved, no change-over yet", "deadline · none", `${saved.payment_deadline ? "deadline" : "none"} · ${saved.transition_at ? "ran" : "none"}`);
  state("R04b nobody's membership changed", flags, JSON.stringify(await q("SELECT id, is_monthly_member FROM players WHERE org_id = $1 ORDER BY id", [W().org])));
  state("R04b members who owe told once", 1, (await notices(W().members[0], { kind: "subscription_open", subscriptionId: sub.id })).length);
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/unpublish`);
  await (await admin())("DELETE", `/api/admin/subscriptions/${sub.id}`);
});

test("classic app: financial flows that need the new app say so and link there (/)", async () => {
  const m = await round("R04b", "2028-08-06", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  for (const p of ps) await register(m, p);
  const r0 = (await reg(m.id, ps[0])).id;
  await (await admin())("PATCH", `/api/admin/registrations/${r0}`, { payment_confirmed: true });
  // The classic app sends these without the new confirmations.
  const rev = await (await admin())("PATCH", `/api/admin/registrations/${r0}`, { payment_confirmed: false }, { raw: true });
  const del = await (await admin())("DELETE", `/api/admin/matches/${m.id}`, undefined, { raw: true });
  const sub = await (await admin())("POST", "/api/admin/subscriptions", { year: 2028, month: 10, pricePerMatch: 40 });
  const pub = await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, {}, { raw: true });
  for (const [label, r] of [["payment reversal", rev], ["round deletion", del], ["month publish", pub]]) {
    state(`R04b classic ${label}: refused with an explanation and a link to the new app (/)`, "428 · / · new app",
      `${r.status} · ${r.body?.nextUrl} · ${/באפליקציה החדשה/.test(r.body?.error || "") ? "new app" : r.body?.error}`);
  }
  state("R04b … and nothing changed", "paid · exists · draft",
    `${(await reg(m.id, ps[0])).payment_confirmed ? "paid" : "unpaid"} · ${(await q("SELECT 1 FROM matches WHERE id = $1", [m.id])).length ? "exists" : "gone"} · ${(await one("SELECT status FROM monthly_subscriptions WHERE id = $1", [sub.id])).status}`);
  await (await admin())("DELETE", `/api/admin/subscriptions/${sub.id}`);
});

test("cancellation after a payment request: 'ממתין לאישור תשלום', kept for the admin", async ({ page }) => {
  const m = await round("R04b", "2028-08-13", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(4, 8), 0);
  for (const p of ps) await register(m, p);
  await cancel(m, ps[1]);
  state("R04b review kept open (may have paid outside the app)", null, (await reg(m.id, ps[1])).cancellation_review);
  await adminHome(page);
  const card = page.locator(".slab", { hasText: ps[1].name }).filter({ hasText: "ממתין לאישור תשלום" }).first();
  state("R04b the admin card says 'ממתין לאישור תשלום', not 'לא שילם'", true, await card.isVisible().catch(() => false));
  await shot(page, "r04b-awaiting-confirmation");
});

test("senior who registered late waits on the bench: the conflict is shown, nothing changed automatically", async ({ page }) => {
  const m = await round("R04b", "2028-08-20", { teams: 2, size: 3, open: false });
  const a = await admin();
  await patchMatch(m.id, { status: "teams_draft" });
  for (let i = 0; i < 2; i++) await a("POST", `/api/admin/matches/${m.id}/pitches`, {});
  const players = [...W().ones.slice(0, 9)];
  const lateSenior = players[8];
  await q("UPDATE players SET is_senior_pitch = (id = $1) WHERE org_id = $2", [lateSenior.id, W().org]);
  await q("UPDATE pitches SET is_senior = (pitch_number = 1) WHERE match_id = $1", [m.id]);
  for (const p of players) await a("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: p.id, status: "attending" });
  const b = await a("POST", `/api/admin/matches/${m.id}/autobalance`, {});
  const onTeams = new Set(b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id))));
  state("R04b registration order decides who plays: the late senior waits", "bench · 3·3 | 0·0", `${onTeams.has(lateSenior.id) ? "plays" : "bench"} · ${teamSizes(b)}`);
  state("R04b the senior keeps a seat (eligibility unchanged)", "seated", ["attending", "payment_pending"].includes((await reg(m.id, lateSenior)).status) ? "seated" : "not seated");
  await adminHome(page);
  await page.getByRole("button", { name: /מגרשים וקבוצות/ }).click();
  const c = sheet(page).locator("#senior-conflict");
  const text = await c.innerText().catch(() => "");
  await shot(page, "r04b-senior-conflict");
  state("R04b the conflict is explained to the admin", true, text.includes(lateSenior.name) && /בכיר/.test(text));
  await q("UPDATE players SET is_senior_pitch = false WHERE org_id = $1", [W().org]);
});
