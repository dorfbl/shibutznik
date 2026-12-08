// B8 · Final acceptance — postponement (twice) with reconfirmation, then
// deleting the round. Paid, credit-paid, subscriber, unpaid one-time and
// standby players; published teams. Checks that money is never changed by a
// postponement, that every state and notice is right and appears once, that
// reviews stay actionable, and that deleting the round restores each used
// credit exactly once and keeps every cash payment for the admin.
import { test } from "@playwright/test";
import { W, apiAs, adminApi, bundle, patchMatch, login, state, shot } from "./h.js";
import { q, one, made, cleanup, round, setPlayer, oneTimers, register, reg, credits, notices, invariants } from "./rh.js";

const A = () => adminApi();
const A2 = () => apiAs(W().admin2.phone);
const S = () => apiAs(W().assistant.phone);
test.afterAll(async () => { await cleanup(); for (const p of W().members) await setPlayer(p, { is_monthly_member: true }); });
const money = async (matchId) => JSON.stringify(await q(
  `SELECT r.player_id, r.payment_confirmed, r.paid_with_credit, p.credits FROM registrations r JOIN players p ON p.id = r.player_id
   WHERE r.match_id = $1 ORDER BY r.player_id`, [matchId]));

test("B8 postponement ×2 with reconfirmation, release, standby fill; then deletion: credits once, cash kept", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await A();
  const sub = W().members[3];
  await setPlayer(sub, { is_monthly_member: true });
  const [cash, cred1, cred2, unpaid, sb1, sb2] = await oneTimers(W().ones.slice(9, 15), 0);
  await q("UPDATE players SET credits = 1 WHERE id = ANY($1::uuid[])", [[cred1.id, cred2.id]]);
  // 6 seats (one pitch 2×3) + 2 waiting.
  const m = await round("B8 דחייה", "2031-06-01", { teams: 2, size: 3, price: 35 });
  for (const p of [sub, cash, cred1, cred2, unpaid, W().members[4], sb1, sb2]) await register(m, p);
  const extraMember = W().members[4];
  await a("PATCH", `/api/admin/registrations/${(await reg(m.id, cash)).id}`, { payment_confirmed: true });
  await a("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_draft" });
  await patchMatch(m.id, { status: "teams_published" });
  let b = await bundle(m.id);
  state("B8P set-up: 6 seated (sub, cash paid, 2 credit, unpaid, member) + 2 waiting; published",
    "6 · 2 · teams_published · true · true · true · false",
    `${b.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status)).length} · ${b.registrations.filter((r) => r.status === "standby").length} · ${b.match.status} · ${(await reg(m.id, cash)).payment_confirmed} · ${(await reg(m.id, cred1)).paid_with_credit} · ${(await reg(m.id, cred2)).paid_with_credit} · ${(await reg(m.id, unpaid)).payment_confirmed}`);
  const money0 = await money(m.id);

  // Postponement 1 (the assistant may postpone, D1), with reconfirmation and a deadline.
  const s = await S();
  const seen = (await bundle(m.id)).match;
  const p1 = await s("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2031-06-08", starts_at: "21:00", location: "אולם ב", reconfirm: true, deadline: new Date(Date.now() + 2 * 864e5).toISOString(),
    expect: { match_date: seen.match_date, starts_at: seen.starts_at.slice(0, 5), location: seen.location }
  }, { raw: true });
  b = await bundle(m.id);
  state("B8P postpone 1 → 200; new date saved, old kept", "200 · 21:00 · אולם ב · true", `${p1.status} · ${b.match.starts_at.slice(0, 5)} · ${b.match.location} · ${Boolean(b.match.previous_match_date)}`);
  state("B8P postponement changed no payment or credit", money0, await money(m.id));
  const everyone = [sub, cash, cred1, cred2, unpaid, extraMember, sb1, sb2];
  state("B8P every registered player told once (incl. waiting list)", "8 × 1", `${(await Promise.all(everyone.map(async (p) => (await notices(p, { kind: "postponed", matchId: m.id })).length))).filter((n) => n === 1).length} × 1`);
  state("B8P everyone asked to reconfirm", 8, b.registrations.filter((r) => r.reconfirm_state === "pending").length);

  // Answers: the subscriber confirms (sent twice), the cash payer declines, the others don't answer.
  await Promise.all([1, 2].map(async () => (await apiAs(sub.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: true }, { raw: true })));
  await (await apiAs(cash.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: false });
  b = await bundle(m.id);
  state("B8P confirmed / declined / pending", "confirmed · cancelled · pending", `${(await reg(m.id, sub)).reconfirm_state} · ${(await reg(m.id, cash)).status} · ${(await reg(m.id, cred1)).reconfirm_state}`);
  state("B8P the decliner's payment stays on the registration, review open, labelled as not their doing", "true · null · true",
    `${(await reg(m.id, cash)).payment_confirmed} · ${(await reg(m.id, cash)).cancellation_review} · ${/דחי|מועד/.test((await reg(m.id, cash)).cancellation_reason || "")}`);
  state("B8P the decliner's team is short (published lineup flagged, nobody moved automatically)", 1, b.pitches.flatMap((p) => p.teams).filter((t) => t.players.length < 3).length);

  // Postponement 2 (repeated): consistent states, one more notice each, nobody re-asked twice by one postponement.
  const seen2 = (await bundle(m.id)).match;
  await a("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2031-06-15", starts_at: "21:00", location: "אולם ב", reconfirm: true, deadline: new Date(Date.now() + 3 * 864e5).toISOString(),
    expect: { match_date: seen2.match_date, starts_at: seen2.starts_at.slice(0, 5), location: seen2.location }
  });
  b = await bundle(m.id);
  state("B8P postpone 2: money still unchanged", money0.replace(/"payment_confirmed":true,"paid_with_credit":false,"credits":0/, "x"), (await money(m.id)).replace(/"payment_confirmed":true,"paid_with_credit":false,"credits":0/, "x"));
  const n2 = await Promise.all([sub, cred1, unpaid, sb1].map(async (p) => (await notices(p, { kind: "postponed", matchId: m.id })).length));
  state("B8P two postponements → two notices each, no duplicates", "2,2,2,2", n2.join());
  state("B8P the player who already declined isn't asked again", "cancelled · 1", `${(await reg(m.id, cash)).status} · ${(await notices(cash, { kind: "postponed", matchId: m.id })).length}`);

  // The deadline moves (unanswered told once), then two admins release all unconfirmed at once.
  await a("POST", `/api/admin/matches/${m.id}/reconfirm/deadline`, { deadline: new Date(Date.now() + 4 * 864e5).toISOString() });
  const pendingNow = (await bundle(m.id)).registrations.filter((r) => r.reconfirm_state === "pending").map((r) => r.player_id);
  state("B8P moving the deadline tells only who hasn't answered, once", pendingNow.length,
    (await Promise.all(everyone.filter((p) => pendingNow.includes(p.id)).map(async (p) => (await notices(p, { kind: "reconfirm_deadline", matchId: m.id })).length))).filter((n) => n === 1).length);
  // The subscriber re-confirms; cred2 confirms; the rest stay unanswered.
  await (await apiAs(sub.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: true });
  await (await apiAs(cred2.phone))("POST", `/api/matches/${m.id}/reconfirm`, { attending: true });
  const rel = await Promise.all([A(), A2()].map(async (api) => (await api)("POST", `/api/admin/matches/${m.id}/reconfirm/release`, { all: true }, { raw: true })));
  b = await bundle(m.id);
  const released = everyone.filter((p) => b.registrations.find((r) => r.player_id === p.id)?.status === "cancelled" && p.id !== cash.id);
  state("B8P release-all by two admins: each unconfirmed player released once and told once", `${rel.map((r) => r.status).sort().join()} · ${released.length} × 1`,
    `${rel.map((r) => r.status).sort().join()} · ${(await Promise.all(released.map(async (p) => (await notices(p, { kind: "reconfirm_declined", matchId: m.id })).length))).filter((n) => n === 1).length} × 1`);
  state("B8P confirmed players kept their seats", "seated · seated", `${["attending", "payment_pending"].includes((await reg(m.id, sub)).status) ? "seated" : "out"} · ${["attending", "payment_pending"].includes((await reg(m.id, cred2)).status) ? "seated" : "out"}`);
  state("B8P releases changed no payment flags (credit stays on the registration)", "true · true", `${(await reg(m.id, cred1)).payment_confirmed} · ${(await reg(m.id, cred1)).paid_with_credit}`);

  // Reviews are actionable: the admin's list has each decliner/released player with what they paid.
  const adminView = await a("GET", `/api/admin?matchId=${m.id}`);
  const cards = (adminView.pendingCancellations || []).filter((c) => c.match_id === m.id);
  state("B8P cancellation reviews listed with payment state (cash payer, credit payer)", "true · true",
    `${cards.some((c) => c.player_id === cash.id && c.payment_confirmed)} · ${cards.some((c) => c.player_id === cred1.id && c.paid_with_credit)}`);
  // The admin decides cred1's review: credit given back once (two admins).
  await Promise.all([A(), A2()].map(async (api) => (await api)("PATCH", `/api/admin/registrations/${(await reg(m.id, cred1)).id}`, { cancellation_review: "אושר זיכוי", credited: true }, { raw: true })));
  state("B8P review: credit returned once", 1, await credits(cred1));

  // Standby promotion onto the short team (published) — one tap per team.
  b = await bundle(m.id);
  const shortTeams = b.pitches.flatMap((p) => p.teams).filter((t) => t.players.length < 3);
  const waiting = b.registrations.filter((r) => r.status === "standby").sort((x, y) => new Date(x.requested_at) - new Date(y.requested_at));
  if (shortTeams.length && waiting.length) {
    const f = await a("POST", `/api/admin/teams/${shortTeams[0].id}/fill`, { registrationId: waiting[0].id }, { raw: true });
    state("B8P standby player put on the short team; told once (published change communicated)", "200 · 1",
      `${f.status} · ${(await notices(everyone.find((p) => p.id === waiting[0].player_id), { kind: "lineup_change", matchId: m.id })).length}`);
  }
  await invariants(m.id, "B8P after postponements");
  // Admin's screen (browser): the reconfirmation summary and the short team are visible.
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", baseURL: "http://127.0.0.1:4217/next/" });
    const page = await ctx.newPage();
    await login(page, W().admin.phone);
    await page.locator("nav.dock button", { hasText: "ניהול" }).click();
    await page.locator(".seg button", { hasText: "המחזור" }).first().click();
    await page.locator(".fixture-strip .kpi", { hasText: "15.6" }).first().click().catch(() => {});
    await page.waitForTimeout(1000);
    const txt = await page.locator("main").innerText();
    state("B8P admin screen (browser): postponement shown (was / now) and reviews waiting", true, /15\.6/.test(txt) && /ביטול|ביטולים|לבדיקה|זיכוי/.test(txt));
    await shot(page, "b8-postponed-admin", true);
    await ctx.close();
  }

  // Deletion: preview → two admins at once → credits restored once, cash recorded once, notices once.
  const preview = await a("GET", `/api/admin/matches/${m.id}/delete-preview`);
  const creditsBefore = { cred1: await credits(cred1), cred2: await credits(cred2) };
  state("B8P deletion preview: cred2's credit to restore (cred1 already credited in review); cash payer's payment kept",
    "true · false · true", `${preview.credits_restored.some((r) => r.playerId === cred2.id)} · ${preview.credits_restored.some((r) => r.playerId === cred1.id)} · ${preview.cash_payments.some((r) => r.playerId === cash.id)}`);
  state("B8P assistant can't delete a round", 403, (await s("DELETE", `/api/admin/matches/${m.id}`, { confirm: true }, { raw: true })).status);
  const dels = await Promise.all([A(), A2()].map(async (api) => (await api)("DELETE", `/api/admin/matches/${m.id}`, { confirm: true }, { raw: true })));
  made.splice(made.indexOf(m.id), 1);
  state("B8P deleted once (the other request: 404)", "200,404", dels.map((d) => d.status).sort().join());
  state("B8P credits: cred2 +1 exactly once, cred1 unchanged (already given back)", `${creditsBefore.cred2 + 1} · ${creditsBefore.cred1}`, `${await credits(cred2)} · ${await credits(cred1)}`);
  const items = await q("SELECT * FROM financial_items WHERE match_id = $1", [m.id]);
  state("B8P cash payment kept as one open item (35 ₪)", "1 · 35 · open", `${items.length} · ${items[0]?.amount} · ${items[0]?.resolved_at ? "resolved" : "open"}`);
  state("B8P deletion logged once with the credits and cash", "1 · 1 · 1", await (async () => {
    const log = await q("SELECT after_value FROM audit_log WHERE action = 'admin_delete_match' AND entity_id = $1", [m.id]);
    return `${log.length} · ${log[0]?.after_value?.creditsRestored?.length} · ${log[0]?.after_value?.cashPaymentsPending?.length}`;
  })());
  state("B8P each affected player told once (cash, credit, still registered)", "1 · 1 · 1",
    `${(await notices(cash, { kind: "round_deleted" })).filter((n) => /B8 דחייה/.test(n.body)).length} · ${(await notices(cred2, { kind: "round_deleted" })).filter((n) => /B8 דחייה/.test(n.body)).length} · ${(await notices(sub, { kind: "round_deleted" })).filter((n) => /B8 דחייה/.test(n.body)).length}`);
  // The open item is resolved once even with two admins.
  const res = await Promise.all([A(), A2()].map(async (api) => (await api)("POST", `/api/admin/financial-items/${items[0].id}/resolve`, { note: "הוחזר במזומן" }, { raw: true })));
  state("B8P open item resolved once", "200,409 · resolved", `${res.map((r) => r.status).sort().join()} · ${(await one("SELECT resolved_at FROM financial_items WHERE id = $1", [items[0].id])).resolved_at ? "resolved" : "open"}`);
  state("B8P history kept: the payment and its resolution are in the activity log", "true · true",
    `${(await q("SELECT 1 FROM audit_log WHERE action = 'payment_confirmed' AND after_value->>'matchId' = $1", [m.id])).length > 0} · ${(await q("SELECT 1 FROM audit_log WHERE action = 'financial_item_resolved' AND entity_id = $1", [items[0].id])).length === 1}`);
  await q("DELETE FROM financial_items WHERE match_id = $1", [m.id]);
});
