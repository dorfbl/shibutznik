// B8 · Final acceptance — the monthly subscription over two consecutive
// months: publishing with deadlines, paid / unpaid / late, the change-over,
// roles independent of membership, existing round registrations, a month
// without a deadline, and the deadline's Israel local time across daylight
// saving (UI default → stored instant). No real time passes: deadlines are
// moved in the test database and the test API checks every second.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, bundle, patchMatch, adminHome, state, shot } from "./h.js";
import { q, one, made, cleanup, round, setPlayer, oneTimers, register, reg, member, notices } from "./rh.js";

const A = () => adminApi();
const subs = [];
const extraRounds = [];
test.afterAll(async () => {
  // Rounds the API can't delete (published results) or that are past-dated are removed directly,
  // so later specs don't see them as "the last published round".
  for (const id of extraRounds) {
    await q("DELETE FROM notification_recipients WHERE notification_id IN (SELECT id FROM notification_log WHERE match_id = $1)", [id]);
    await q("DELETE FROM notification_log WHERE match_id = $1", [id]);
    await q("DELETE FROM financial_items WHERE match_id = $1", [id]);
    await q("DELETE FROM registrations WHERE match_id = $1", [id]);
    await q("DELETE FROM matches WHERE id = $1", [id]);
    const i = made.indexOf(id); if (i >= 0) made.splice(i, 1);
  }
  await cleanup();
  for (const id of subs) {
    await q("DELETE FROM notification_recipients WHERE notification_id IN (SELECT id FROM notification_log WHERE subscription_id = $1)", [id]);
    await q("DELETE FROM notification_log WHERE subscription_id = $1", [id]);
    await q("DELETE FROM subscription_signups WHERE subscription_id = $1", [id]);
    await q("DELETE FROM monthly_subscriptions WHERE id = $1", [id]);
  }
  for (const p of [...W().members, W().admin, W().admin2]) await setPlayer(p, { is_monthly_member: true });
  void made;
});
async function waitFor(fn, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 200)); }
  return false;
}
const ranOnce = async (id) => (await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'subscription_deadline_transition' AND entity_id = $1", [id]))[0].n;

test("B8S two months: pay before, never, late; change-over once; roles untouched; rounds stay consistent", async () => {
  test.setTimeout(120_000);
  const a = await A();
  const [early, never, late, nextOnly] = W().members.slice(0, 4);
  const admin2 = W().admin2;
  for (const p of [early, never, late, nextOnly, admin2]) await setPlayer(p, { is_monthly_member: true });
  const july = await a("POST", "/api/admin/subscriptions", { year: 2031, month: 7, pricePerMatch: 40 }); subs.push(july.id);
  const aug = await a("POST", "/api/admin/subscriptions", { year: 2031, month: 8, pricePerMatch: 40 }); subs.push(aug.id);
  await a("POST", `/api/admin/subscriptions/${july.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  await a("POST", `/api/admin/subscriptions/${aug.id}/publish`, { deadline: new Date(Date.now() + 30 * 864e5).toISOString() });
  for (const p of [early, never, late]) await (await apiAs(p.phone))("POST", `/api/subscriptions/${july.id}/signup`);
  await (await apiAs(nextOnly.phone))("POST", `/api/subscriptions/${aug.id}/signup`);
  const signupId = async (sub, p) => (await one("SELECT id FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2", [sub, p.id])).id;
  // Paid before the deadline (July) and a member who paid only for August (a later month counts).
  await a("PATCH", `/api/admin/subscriptions/${july.id}/signups/${await signupId(july.id, early)}`, { paid: true });
  await a("PATCH", `/api/admin/subscriptions/${aug.id}/signups/${await signupId(aug.id, nextOnly)}`, { paid: true });
  // Reminders reach only who still owes for the month.
  const audience = await a("POST", "/api/admin/notifications/preview", { audienceType: "unpaid_subscription" });
  // With July and August both open, "didn't pay the subscription" means the latest month (August).
  const all = (await a("POST", "/api/admin/notifications/preview", { audienceType: "unpaid_subscription" })).count;
  const ids = (await q(`SELECT p.id FROM players p WHERE p.org_id = $1 AND p.status = 'active' AND (EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id AND NOT s.paid) OR (p.is_monthly_member AND NOT EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id)))`, [W().org, aug.id])).map((r) => r.id);
  state("B8S payment reminder (latest open month): excludes who paid August, includes who paid only July", `${ids.length} · false · true`,
    `${all} · ${ids.includes(nextOnly.id)} · ${ids.includes(early.id)}`);
  void audience;

  // A round in July where the unpaid members are registered as members today.
  // A finished historical round where `never` played as a member.
  const past = await round("B8 עבר", "2031-06-29", { teams: 2, size: 2 }); extraRounds.push(past.id);
  await register(past, never);
  await q("UPDATE matches SET status = 'stats_published' WHERE id = $1", [past.id]);
  const oldRegBefore = JSON.stringify(await reg(past.id, never));
  // A round nobody closed whose date has passed (as found in production: an October round still "teams_draft").
  const stale = await round("B8 ישן פתוח", "2026-11-01", { teams: 2, size: 2 }); extraRounds.push(stale.id);
  await register(stale, never);
  const staleBefore = JSON.stringify(await reg(stale.id, never));
  // A member whose seat was approved as paid by the old app (logged approval, no cash marker) — e.g. during a rollback.
  const oldApp = W().members[4];
  await setPlayer(oldApp, { is_monthly_member: true });
  const [cashP, credP] = await oneTimers(W().ones.slice(10, 12), 0);
  await q("UPDATE players SET credits = 1 WHERE id = $1", [credP.id]);
  const m = await round("B8 מנוי", "2031-07-06", { teams: 3, size: 2 });
  for (const p of [early, never, late, nextOnly, cashP, credP, oldApp]) await register(m, p);
  const oldReg = await reg(m.id, oldApp);
  await q(`INSERT INTO audit_log (org_id, action, entity_type, entity_id, before_value, after_value) VALUES ($1, 'admin_update_registration', 'registration', $2, '{"payment_confirmed": false}', '{"payment_confirmed": true}')`, [W().org, oldReg.id]);
  await a("PATCH", `/api/admin/registrations/${(await reg(m.id, cashP)).id}`, { payment_confirmed: true });
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { status: "teams_published" });
  const teamOf = async (p) => (await bundle(m.id)).pitches.flatMap((x) => x.teams).find((t) => t.players.some((y) => y.id === p.id))?.id || null;
  const neverTeam = await teamOf(never);
  state("B8S before the deadline: all four hold member seats (attending, covered — not cash)", "attending,attending,attending,attending · 0",
    `${(await Promise.all([early, never, late, nextOnly].map(async (p) => (await reg(m.id, p)).status))).join()} · ${(await Promise.all([early, never, late, nextOnly].map(async (p) => (await reg(m.id, p)).paid_cash))).filter(Boolean).length}`);

  // The July deadline passes.
  await q("UPDATE monthly_subscriptions SET payment_deadline = now() - interval '1 second' WHERE id = $1", [july.id]);
  await waitFor(async () => Boolean((await one("SELECT transition_at FROM monthly_subscriptions WHERE id = $1", [july.id])).transition_at));
  await new Promise((r) => setTimeout(r, 2500)); // several more ticks
  state("B8S change-over ran exactly once", 1, await ranOnce(july.id));
  state("B8S membership after the deadline: paid-early yes, never no, late no (yet), paid-August yes, admin no",
    "true · false · false · true · false", `${await member(early)} · ${await member(never)} · ${await member(late)} · ${await member(nextOnly)} · ${await member(admin2)}`);
  state("B8S admin's role and access untouched", "admin · 200", `${(await one("SELECT role FROM players WHERE id = $1", [admin2.id])).role} · ${(await (await apiAs(admin2.phone))("GET", "/api/admin", undefined, { raw: true })).status}`);
  state("B8S lapse told once each", "1,1,1", (await Promise.all([never, late, admin2].map(async (p) => (await notices(p, { kind: "subscription_lapsed", subscriptionId: july.id })).length))).join());
  // Existing round registrations after the lapse (decision of 2026-12-08): seat kept, coverage removed, one-time payment due.
  await new Promise((r) => setTimeout(r, 1500)); // reconcile runs right after the change-over and on every tick
  const neverReg = await reg(m.id, never);
  state("B8-05 lapsed member: seat and team kept, no longer covered → owes the one-time payment", `payment_pending · false · false · ${neverTeam}`,
    `${neverReg.status} · ${neverReg.payment_confirmed} · ${neverReg.paid_cash} · ${await teamOf(never)}`);
  state("B8-05 … told once, with the payment request on their home screen", `1 · ${m.one_time_price || 30} · true`,
    `${(await notices(never, { kind: "payment_request", matchId: m.id })).length} · ${(await (await apiAs(never.phone))("GET", "/api/bootstrap")).payment?.match?.amount} · ${Boolean((await (await apiAs(never.phone))("GET", "/api/bootstrap")).payment?.match?.url)}`);
  state("B8-05 member who paid (early) and member covered by August untouched", "attending · true · attending · true",
    `${(await reg(m.id, early)).status} · ${(await reg(m.id, early)).payment_confirmed} · ${(await reg(m.id, nextOnly)).status} · ${(await reg(m.id, nextOnly)).payment_confirmed}`);
  await new Promise((r) => setTimeout(r, 2500));
  state("B8-05 idempotent: repeated ticks change and tell nothing more", "1 · 1",
    `${(await notices(never, { kind: "payment_request", matchId: m.id })).length} · ${(await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'subscription_coverage_removed' AND entity_id = $1", [neverReg.id]))[0].n}`);
  state("B8-05 historical round untouched", oldRegBefore, JSON.stringify(await reg(past.id, never)));
  state("B8-05 an open round whose date has passed is history: untouched", staleBefore, JSON.stringify(await reg(stale.id, never)));
  state("B8-05 a payment the old app approved (logged) is money received: kept, marked cash, no notice", "true · true · 0",
    `${(await reg(m.id, oldApp)).payment_confirmed} · ${(await reg(m.id, oldApp)).paid_cash} · ${(await notices(oldApp, { kind: "payment_request", matchId: m.id })).length}`);
  state("B8-05 actual cash and credit payments untouched", "true · true · true · true",
    `${(await reg(m.id, cashP)).payment_confirmed} · ${(await reg(m.id, cashP)).paid_cash} · ${(await reg(m.id, credP)).payment_confirmed} · ${(await reg(m.id, credP)).paid_with_credit}`);
  const preview = await a("GET", `/api/admin/matches/${m.id}/delete-preview`);
  state("B8-05 deleting the round would record only real cash (never the lapsed coverage)", "true · false",
    `${preview.cash_payments.some((r) => r.playerId === cashP.id)} · ${preview.cash_payments.some((r) => r.playerId === never.id || r.playerId === late.id)}`);
  // Late payment restores membership at once; coverage returns and the open payment request goes.
  await a("PATCH", `/api/admin/subscriptions/${july.id}/signups/${await signupId(july.id, late)}`, { paid: true });
  state("B8S late payment: member again, round seat covered, no payment request left", "true · attending · true · false · null",
    `${await member(late)} · ${(await reg(m.id, late)).status} · ${(await reg(m.id, late)).payment_confirmed} · ${(await reg(m.id, late)).paid_cash} · ${(await (await apiAs(late.phone))("GET", "/api/bootstrap")).payment?.match?.amount ?? null}`);
  // Both paid: the lapsed member pays the round (cash), then the subscription → one review item, nothing refunded.
  await a("PATCH", `/api/admin/registrations/${neverReg.id}`, { payment_confirmed: true });
  const creditsBefore = Number((await one("SELECT credits FROM players WHERE id = $1", [never.id])).credits);
  const nid = await signupId(july.id, never);
  await Promise.all([A(), apiAs(W().admin2.phone)].map(async (api) => (await api)("PATCH", `/api/admin/subscriptions/${july.id}/signups/${nid}`, { paid: true }, { raw: true })));
  const items = await q("SELECT * FROM financial_items WHERE match_id = $1 AND player_id = $2 AND kind = 'double_payment'", [m.id, never.id]);
  state("B8-05 paid twice → exactly one review item (two admins), no automatic credit or refund", `1 · ${m.one_time_price || 30} · ${creditsBefore}`,
    `${items.length} · ${items[0]?.amount} · ${Number((await one("SELECT credits FROM players WHERE id = $1", [never.id])).credits)}`);
  // Round deletion: credits back once, real cash once — no item for subscription coverage, no second item for the same money.
  const del = await a("DELETE", `/api/admin/matches/${m.id}`, { confirm: true }, { raw: true });
  made.splice(made.indexOf(m.id), 1);
  const fi = await q("SELECT player_id, kind FROM financial_items WHERE match_id = $1 ORDER BY kind", [m.id]);
  state("B8-05 deletion: cash payers → one item each; paid-twice → its existing item only; covered members → none; credit restored", "200 · 3 · cash 2 · double 1 · members 0 · credit 1",
    `${del.status} · ${fi.length} · cash ${fi.filter((x) => x.kind === "deleted_round_payment" && [cashP.id, oldApp.id].includes(x.player_id)).length} · double ${fi.filter((x) => x.kind === "double_payment").length} · members ${fi.filter((x) => [early.id, late.id, nextOnly.id].includes(x.player_id)).length} · credit ${Number((await one("SELECT credits FROM players WHERE id = $1", [credP.id])).credits)}`);
  await q("DELETE FROM financial_items WHERE match_id = $1", [m.id]);

  // August: its own deadline later; the July change-over didn't touch it.
  state("B8S August untouched by July's change-over", "null", String((await one("SELECT transition_at FROM monthly_subscriptions WHERE id = $1", [aug.id])).transition_at));
  // Changing August's deadline before it passes is allowed and doesn't run anything now.
  await a("PATCH", `/api/admin/subscriptions/${aug.id}`, { paymentDeadline: new Date(Date.now() + 10 * 864e5).toISOString() });
  await new Promise((r) => setTimeout(r, 1500));
  state("B8S moving a future deadline runs nothing", 0, await ranOnce(aug.id));
  // A month without a deadline (D13): nothing happens by itself.
  const sept = await a("POST", "/api/admin/subscriptions", { year: 2031, month: 9, pricePerMatch: 40 }); subs.push(sept.id);
  await q("UPDATE monthly_subscriptions SET status = 'open', published_at = now(), payment_deadline = NULL WHERE id = $1", [sept.id]);
  await new Promise((r) => setTimeout(r, 2000));
  state("B8S open month without a deadline: no change-over, no lapse", "0 · true", `${await ranOnce(sept.id)} · ${await member(early)}`);
});

test("B8S deadline in Israel time across daylight saving: UI default and stored instant", async ({ page }) => {
  // April 2032: first game Sunday 4.4 → default deadline Friday 2.4 12:00 (summer time, UTC+3).
  // November 2032: first game Sunday 7.11 → Friday 5.11 12:00 (winter time, UTC+2).
  const a = await A();
  const results = [];
  for (const [year, month, label, expectedUtc] of [[2032, 4, "אפריל 2032", "2032-04-02T09:00:00.000Z"], [2032, 11, "נובמבר 2032", "2032-11-05T10:00:00.000Z"]]) {
    const sub = await a("POST", "/api/admin/subscriptions", { year, month, pricePerMatch: 40 }); subs.push(sub.id);
    const dates = (await one("SELECT match_dates FROM monthly_subscriptions WHERE id = $1", [sub.id])).match_dates;
    await adminHome(page);
    await page.locator(".seg button", { hasText: "מועדון" }).first().click();
    await page.locator(".seg button", { hasText: "מנוי" }).click();
    await page.locator(".hscroll .kpi", { hasText: label }).click();
    await page.getByRole("button", { name: "פרסום החודש" }).click();
    const pv = page.locator("#publish-preview");
    await pv.waitFor();
    const input = page.locator(".sheet input[type=datetime-local]").last();
    const shown = await input.inputValue();
    const { swipe } = await import("./h.js");
    await swipe(page, page.locator(".sheet", { has: pv }));
    await page.waitForTimeout(1200);
    const saved = (await one("SELECT payment_deadline FROM monthly_subscriptions WHERE id = $1", [sub.id])).payment_deadline;
    results.push(`${dates[0]} → ${shown} → ${saved ? new Date(saved).toISOString() : "none"}`);
    state(`B8S DST ${label}: default "two days before the first game at 12:00" stored as Israel time`, `${expectedUtc}`, saved ? new Date(saved).toISOString() : "none");
    await shot(page, `b8-sub-deadline-${month}`);
    await a("POST", `/api/admin/subscriptions/${sub.id}/unpublish`).catch(() => {});
  }
  console.log(results.join("\n"));
});
