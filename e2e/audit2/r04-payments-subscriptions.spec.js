// R04 · Remediation batch 4 — payments, credits, round deletion, and the
// subscription month change-over (D3). Every significant money operation is
// checked against what was saved in the database, repeated, raced between two
// admins, and (where it matters) retried after a lost response. No real
// payment or push is ever made: links point at a reserved test domain and the
// test API runs without push keys.
import { test } from "@playwright/test";
import { spawn } from "node:child_process";
import { W, apiAs, adminApi, bundle, patchMatch, login, adminHome, sheet, state, shot, swipe } from "./h.js";
import { q, one, made, cleanup, round, setPlayer, oneTimers, register, cancel, regOf, reg, credits, member, notices, audits, published, teamsSnapshot, invariants } from "./rh.js";

test.afterEach(cleanup);
const admin = () => adminApi();
const admin2 = () => apiAs(W().admin2.phone);
const assistant = () => apiAs(W().assistant.phone);
const boot = async (p) => (await apiAs(p.phone))("GET", "/api/bootstrap");
const audience = async (type, params = {}) => (await (await admin())("POST", "/api/admin/notifications/preview", { audienceType: type, audienceParams: params })).count;
const countAudit = async (action, entityId) => (await audits(action, "AND entity_id = $3", [entityId])).length;

test("round payment: request visible at once, link push once, approval once, reminders only to who owes", async () => {
  const m = await round("R04", "2028-04-02", { teams: 2, size: 2, price: 35 });
  const ps = await oneTimers(W().ones.slice(0, 5), 0);
  for (const p of ps) await register(m, p); // 4 seated, the 5th waits
  const b0 = await boot(ps[0]);
  state("R04 seated one-timer sees the payment request right away (amount, round, link)", "35 · R04 · https://pay.example.test/round",
    `${b0.payment?.match?.amount} · ${String(b0.payment?.match?.title || "").slice(0, 3)} · ${b0.payment?.match?.url}`);
  state("R04 round reminder audience = the 4 who owe", 4, await audience("unpaid_round", { matchId: m.id }));

  // The admin pushes the payment link — twice (double tap / second admin).
  const r1 = (await reg(m.id, ps[0])).id;
  const s1 = await (await admin())("POST", `/api/admin/registrations/${r1}/payment-link`, { notify: true }, { raw: true });
  const s2 = await (await admin2())("POST", `/api/admin/registrations/${r1}/payment-link`, { notify: true }, { raw: true });
  state("R04 payment push: first sent, repeat refused", "201 · 409", `${s1.status} · ${s2.status}`);
  state("R04 player has exactly one payment notice", 1, (await notices(ps[0], { kind: "payment_request", matchId: m.id })).length);

  // Two admins approve the same payment at the same moment, then once more.
  await Promise.all([admin, admin2].map(async (who) => (await who())("PATCH", `/api/admin/registrations/${r1}`, { payment_confirmed: true }, { raw: true })));
  await (await admin())("PATCH", `/api/admin/registrations/${r1}`, { payment_confirmed: true });
  const saved = await reg(m.id, ps[0]);
  state("R04 approved: paid and seated", "true · attending", `${saved.payment_confirmed} · ${saved.status}`);
  state("R04 approval logged exactly once despite 3 approvals", 1, await countAudit("payment_confirmed", r1));
  state("R04 paid player no longer has a payment request", null, (await boot(ps[0])).payment);
  state("R04 reminders now reach only the 3 who still owe", 3, await audience("unpaid_round", { matchId: m.id }));
  // A player who leaves is not reminded either; the one promoted in their
  // place now owes (and is reminded) instead.
  await cancel(m, ps[3]);
  const sample = (await (await admin())("POST", "/api/admin/notifications/preview", { audienceType: "unpaid_round", audienceParams: { matchId: m.id } })).sample.map((x) => x.id);
  state("R04 player who cancelled gets no reminder and no payment card; the promoted one does", "3 · none · out · in",
    `${sample.length} · ${(await boot(ps[3])).payment ? "card" : "none"} · ${sample.includes(ps[3].id) ? "in" : "out"} · ${sample.includes(ps[4].id) ? "in" : "out"}`);
  // Assistants can't approve money (D1).
  const r2 = (await reg(m.id, ps[1])).id;
  state("R04 assistant can't approve a payment", 403, (await (await assistant())("PATCH", `/api/admin/registrations/${r2}`, { payment_confirmed: true }, { raw: true })).status);
  state("R04 … and nothing changed", false, (await reg(m.id, ps[1])).payment_confirmed);
  // The matchday stays the assistant's: removing a player works; closing the
  // money review (or granting a credit) is the full admin's.
  const r3 = (await reg(m.id, ps[2])).id;
  state("R04 assistant can't close a review / grant a credit", 403, (await (await assistant())("PATCH", `/api/admin/registrations/${r3}`, { status: "cancelled", cancellation_review: "הוסר ע״י המנהל" }, { raw: true })).status);
  state("R04 assistant can remove a player (review left for the full admin)", "200 · cancelled · open",
    `${(await (await assistant())("PATCH", `/api/admin/registrations/${r3}`, { status: "cancelled", cancellation_reason: "לא הגיע" }, { raw: true })).status} · ${(await reg(m.id, ps[2])).status} · ${(await reg(m.id, ps[2])).cancellation_review === null ? "open" : "closed"}`);
  await invariants(m.id, "round payment");
});

test("payment reversal: explicit only, keeps seat and published team, restores a credit once, refused for members", async () => {
  const m = await round("R04", "2028-04-09", { teams: 2, size: 2 });
  const ps = await oneTimers(W().ones.slice(4, 8), 0);
  await q("UPDATE players SET credits = 1 WHERE id = $1", [ps[1].id]);
  for (const p of ps) await register(m, p);
  for (const p of [ps[0], ps[2], ps[3]]) await (await admin())("PATCH", `/api/admin/registrations/${(await reg(m.id, p)).id}`, { payment_confirmed: true });
  await (await admin())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { status: "teams_published" });
  const snap = teamsSnapshot(await bundle(m.id));
  const cashId = (await reg(m.id, ps[0])).id;
  state("R04 reversal without explicit confirmation is refused", 428, (await (await admin())("PATCH", `/api/admin/registrations/${cashId}`, { payment_confirmed: false }, { raw: true })).status);
  state("R04 … still paid", true, (await reg(m.id, ps[0])).payment_confirmed);
  await Promise.all([admin, admin2].map(async (who) => (await who())("PATCH", `/api/admin/registrations/${cashId}`, { payment_confirmed: false, reverse: true }, { raw: true })));
  const after = await reg(m.id, ps[0]);
  state("R04 reversed: unpaid, seat kept (payment pending), new request open", "false · payment_pending · request", `${after.payment_confirmed} · ${after.status} · ${after.payment_link_sent_at ? "request" : "none"}`);
  state("R04 reversal logged once (two admins at once)", 1, await countAudit("payment_reversed", cashId));
  state("R04 published teams untouched by the reversal", snap, teamsSnapshot(await bundle(m.id)));

  // Credit-paid seat: reversal gives the credit back — once.
  const creditId = (await reg(m.id, ps[1])).id;
  state("R04 setup: credit spent", "0 · true", `${await credits(ps[1])} · ${(await reg(m.id, ps[1])).paid_with_credit}`);
  await (await admin())("PATCH", `/api/admin/registrations/${creditId}`, { payment_confirmed: false, reverse: true });
  await (await admin())("PATCH", `/api/admin/registrations/${creditId}`, { payment_confirmed: false, reverse: true });
  state("R04 credit reversal: credit back exactly once, marker cleared", "1 · false", `${await credits(ps[1])} · ${(await reg(m.id, ps[1])).paid_with_credit}`);
  state("R04 credit restoration logged once", 1, (await audits("credit_restored", "AND entity_id = $3 AND after_value->>'registrationId' = $4", [ps[1].id, creditId])).length);

  // Members aren't "paid" per round — nothing to reverse.
  const mem = W().members[6];
  await setPlayer(mem, { is_monthly_member: true });
  await (await admin())("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: mem.id, status: "standby" });
  const memReg = (await reg(m.id, mem)).id;
  state("R04 reversing a member's round is refused", 400, (await (await admin())("PATCH", `/api/admin/registrations/${memReg}`, { payment_confirmed: false, reverse: true }, { raw: true })).status);
  await invariants(m.id, "reversal");
});

test("credits: manual change is race- and retry-safe, never negative, explained in the history", async () => {
  const p = W().ones[8];
  await oneTimers([p], 0);
  // Two admins add a credit from the same screen at the same moment (0 → 1).
  const res = await Promise.all([admin, admin2].map(async (who) => (await who())("PATCH", `/api/admin/players/${p.id}`, { credits: 1, expectCredits: 0, creditReason: "פיצוי" }, { raw: true })));
  state("R04 concurrent manual grant from the same balance: one wins, one is told", "200,409", res.map((r) => r.status).sort().join());
  state("R04 balance after the race", 1, await credits(p));
  // The same request retried after a lost answer does nothing.
  state("R04 retried grant refused, balance unchanged", "409 · 1",
    `${(await (await admin())("PATCH", `/api/admin/players/${p.id}`, { credits: 1, expectCredits: 0 }, { raw: true })).status} · ${await credits(p)}`);
  state("R04 can't go below zero", 400, (await (await admin())("PATCH", `/api/admin/players/${p.id}`, { creditsDelta: -5 }, { raw: true })).status);
  let dbRefused = false;
  try { await q("UPDATE players SET credits = -1 WHERE id = $1", [p.id]); } catch { dbRefused = true; }
  state("R04 the database itself refuses a negative balance", true, dbRefused);
  state("R04 assistant can't change credits", 403, (await (await assistant())("PATCH", `/api/admin/players/${p.id}`, { credits: 5 }, { raw: true })).status);
  const hist = await (await admin())("GET", `/api/admin/players/${p.id}/credit-history`);
  state("R04 credit history explains the manual grant (who, before→after, reason)", true,
    hist.some((h) => h.action === "credit_adjusted" && h.after_value.before === 0 && h.after_value.after === 1 && h.after_value.reason === "פיצוי" && h.actor_name));
});

test("credit lifecycle: spend once, cancel, grant back once (two admins), reuse", async () => {
  const p = W().ones[9];
  await oneTimers([p], 1);
  const r1 = await round("R04", "2028-04-16", { teams: 2, size: 2 });
  const r2 = await round("R04", "2028-04-23", { teams: 2, size: 2 });
  const fill = await oneTimers(W().ones.slice(10, 13), 0);
  // Double tap + two rounds at once: one credit pays for exactly one seat.
  await Promise.all([register(r1, p), register(r1, p), register(r2, p)]);
  const paidBy = [await reg(r1.id, p), await reg(r2.id, p)].filter((x) => x?.paid_with_credit).length;
  state("R04 one credit, three simultaneous registrations → one seat paid by credit, balance 0", "1 · 0", `${paidBy} · ${await credits(p)}`);
  state("R04 credit use logged once", 1, (await audits("credit_used", "AND entity_id = $3", [p.id])).length);
  const used = (await reg(r1.id, p))?.paid_with_credit ? r1 : r2;
  for (const f of fill) await register(used, f);
  await cancel(used, p, "חתונה");
  const r = await reg(used.id, p);
  state("R04 cancelling after using a credit: payment kept on the row, review open", "credit · open", `${r.paid_with_credit && r.payment_confirmed ? "credit" : "lost"} · ${r.cancellation_review === null ? "open" : r.cancellation_review}`);
  await Promise.all([admin, admin2].map(async (who) => (await who())("PATCH", `/api/admin/registrations/${r.id}`, { cancellation_review: "אושר זיכוי", credited: true }, { raw: true })));
  state("R04 two admins approve the credit at once → granted once", 1, await credits(p));
  const other = used === r1 ? r2 : r1;
  if (!(await reg(other.id, p))) await register(other, p);
  else { await (await apiAs(p.phone))("POST", `/api/matches/${other.id}/register`, { attending: false }); await register(other, p); }
  state("R04 the returned credit is used again on the next round", "true · 0", `${(await reg(other.id, p)).paid_with_credit} · ${await credits(p)}`);
  await invariants(used.id, "credit lifecycle");
});

test("deleting a round: summary first, credits back exactly once, cash kept as an open item, players told", async () => {
  const m = await round("R04", "2028-04-30", { teams: 2, size: 2, price: 40 });
  const [byCredit, byCash, unpaid] = await oneTimers(W().ones.slice(13, 16), 0);
  await q("UPDATE players SET credits = 1 WHERE id = $1", [byCredit.id]);
  const mem = W().members[5];
  await setPlayer(mem, { is_monthly_member: true });
  for (const p of [byCredit, byCash, unpaid, mem]) await register(m, p);
  await (await admin())("PATCH", `/api/admin/registrations/${(await reg(m.id, byCash)).id}`, { payment_confirmed: true });
  const preview = await (await admin())("GET", `/api/admin/matches/${m.id}/delete-preview`);
  state("R04 deletion summary: 4 affected, 1 credit back, 1 cash payment (40)", "4 · 1 · 1 · 40",
    `${preview.affected.length} · ${preview.credits_restored.length} · ${preview.cash_payments.length} · ${preview.cash_payments[0]?.amount}`);
  state("R04 assistant can't delete a round", 403, (await (await assistant())("DELETE", `/api/admin/matches/${m.id}`, { confirm: true }, { raw: true })).status);
  state("R04 deletion without explicit confirmation is refused", 428, (await (await admin())("DELETE", `/api/admin/matches/${m.id}`, {}, { raw: true })).status);
  const both = await Promise.all([admin, admin2].map(async (who) => (await who())("DELETE", `/api/admin/matches/${m.id}`, { confirm: true }, { raw: true })));
  made.splice(made.indexOf(m.id), 1);
  state("R04 two admins delete at once: one deletes, the other finds it gone", "200,404", both.map((x) => x.status).sort().join());
  state("R04 round gone from the database", 0, (await q("SELECT 1 FROM matches WHERE id = $1", [m.id])).length);
  state("R04 credit restored exactly once", 1, await credits(byCredit));
  const items = await q("SELECT * FROM financial_items WHERE match_id = $1", [m.id]);
  state("R04 cash payment kept as one open item (not refunded)", "1 · 40 · open", `${items.length} · ${items[0]?.amount} · ${items[0]?.resolved_at ? "resolved" : "open"}`);
  state("R04 deletion audit records restored credits and open payments", true,
    (await q("SELECT after_value FROM audit_log WHERE action = 'admin_delete_match' AND entity_id = $1", [m.id])).some((a) => a.after_value.creditsRestored?.length === 1 && a.after_value.cashPaymentsPending?.length === 1));
  // Only this round's notices (other rounds are deleted by test clean-up too).
  const told = async (p, re) => (await notices(p, { kind: "round_deleted" })).filter((n) => String(n.dedupe_key).startsWith(`round_deleted:${m.id}`) && re.test(n.body)).length;
  state("R04 players told once each (credit / payment / plain)", "1,1,1,1",
    [await told(byCredit, /הזיכוי/), await told(byCash, /40 ₪/), await told(unpaid, /בוטל/), await told(mem, /בוטל/)].join());
  // The open item: two admins resolve it at once with a credit → one credit.
  const before = await credits(byCash);
  const res = await Promise.all([admin, admin2].map(async (who) => (await who())("POST", `/api/admin/financial-items/${items[0].id}/resolve`, { credit: true }, { raw: true })));
  state("R04 open payment resolved once", "200,409", res.map((x) => x.status).sort().join());
  state("R04 … giving exactly one credit", before + 1, await credits(byCash));
});

test("a round with recorded results can't be deleted", async () => {
  const m = await round("R04", "2028-05-07", { teams: 2, size: 2 });
  await published(m, await oneTimers(W().ones.slice(0, 4), 0));
  const b = await bundle(m.id);
  await (await admin())("POST", `/api/admin/pitches/${b.pitches[0].id}/games`, { teamAId: b.pitches[0].teams[0].id, teamBId: b.pitches[0].teams[1].id, teamAGoals: 2, teamBGoals: 1 });
  await patchMatch(m.id, { status: "finished" });
  const res = await (await admin())("DELETE", `/api/admin/matches/${m.id}`, { confirm: true }, { raw: true });
  state("R04 finished round with a game: deletion refused", "409 · has_results", `${res.status} · ${res.body?.code}`);
  state("R04 … and it still exists", 1, (await q("SELECT 1 FROM matches WHERE id = $1", [m.id])).length);
  await patchMatch(m.id, { status: "teams_published" });
  await q("DELETE FROM game_results WHERE pitch_id = $1", [b.pitches[0].id]);
});

// ── Subscription month change-over (D3) ──
async function newMonth(year, month, price = 40) {
  const s = await (await admin())("POST", "/api/admin/subscriptions", { year, month, pricePerMatch: price });
  return s;
}
const memberFlags = async () => Object.fromEntries((await q("SELECT id, is_monthly_member FROM players WHERE org_id = $1", [W().org])).map((r) => [r.id, r.is_monthly_member]));
async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); }
  return false;
}

test("D3: publishing keeps every member; payment visible at once; deadline change-over runs once; late payment restores", async () => {
  // Start from a known membership: the 8 members, both admins.
  const [paidM, signedM, silentM] = W().members;
  for (const p of [paidM, signedM, silentM, W().admin2]) await setPlayer(p, { is_monthly_member: true });
  await q("UPDATE players SET credits = 1 WHERE id = $1", [paidM.id]);
  const sub = await newMonth(2028, 5, 40);
  const preview = await (await admin())("GET", `/api/admin/subscriptions/${sub.id}/publish-preview`);
  state("R04 publish preview lists the members who must pay, admins included", true,
    [paidM, signedM, silentM, W().admin2].every((p) => preview.at_risk.some((x) => x.id === p.id)) && preview.at_risk.some((x) => x.role === "admin"));
  state("R04 assistant can't see or publish subscriptions", "403 · 403",
    `${(await (await assistant())("GET", `/api/admin/subscriptions/${sub.id}/publish-preview`, undefined, { raw: true })).status} · ${(await (await assistant())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() }, { raw: true })).status}`);
  state("R04 publishing with a past deadline is refused", 400, (await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() - 6e4).toISOString() }, { raw: true })).status);
  const flagsBefore = await memberFlags();
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  state("R04 publishing changed nobody's membership (D3)", JSON.stringify(flagsBefore), JSON.stringify(await memberFlags()));
  // Unpublish + publish again must not notify twice.
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/unpublish`);
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  for (const p of [paidM, signedM, silentM, W().admin2]) state(`R04 ${p.name}: told once that the month is open`, 1, (await notices(p, { kind: "subscription_open", subscriptionId: sub.id })).length);

  // Signing up IS the payment request: amount and the matching link at once.
  for (const p of [paidM, signedM]) await (await apiAs(p.phone))("POST", `/api/subscriptions/${sub.id}/signup`);
  const days = (await one("SELECT jsonb_array_length(match_dates) AS n FROM monthly_subscriptions WHERE id = $1", [sub.id])).n;
  const b = await boot(signedM);
  state("R04 subscriber sees amount, link for the right number of days and the deadline", `${days * 40} · https://pay.example.test/sub-${days} · deadline`,
    `${b.payment?.subscription?.amount} · ${b.payment?.subscription?.url} · ${b.payment?.subscription?.deadline ? "deadline" : "none"}`);
  state("R04 a credit is knocked off the amount for the player who has one", (days - 1) * 40, (await boot(paidM)).payment?.subscription?.amount);

  // Two admins mark the same payment at once → paid once, credit spent once.
  const signupOf = async (p) => one("SELECT * FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2", [sub.id, p.id]);
  const sp = await signupOf(paidM);
  await Promise.all([admin, admin2].map(async (who) => (await who())("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${sp.id}`, { paid: true }, { raw: true })));
  state("R04 concurrent approval: paid once, one credit used", "true · 1 · 0", `${(await signupOf(paidM)).paid} · ${(await signupOf(paidM)).credits_used} · ${await credits(paidM)}`);
  state("R04 subscription approval logged once", 1, await countAudit("admin_mark_signup_paid", sp.id));
  // Un-marking: refused without confirmation; with it, before the deadline the
  // player's membership is what it was before (a member) and the credit returns.
  state("R04 un-marking without confirmation is refused", 428, (await (await admin())("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${sp.id}`, { paid: false }, { raw: true })).status);
  await (await admin())("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${sp.id}`, { paid: false, reverse: true });
  state("R04 un-marked before the deadline: unpaid, still a member, credit back", "false · true · 1", `${(await signupOf(paidM)).paid} · ${await member(paidM)} · ${await credits(paidM)}`);
  await (await admin())("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${sp.id}`, { paid: true });
  state("R04 subscription reminders go only to who still owes", true,
    await audience("unpaid_subscription") >= 3 && !(await (await admin())("POST", "/api/admin/notifications/preview", { audienceType: "unpaid_subscription" })).sample.some((x) => x.id === paidM.id));

  // A round where the unpaid subscriber is registered (as a member, today).
  const m = await round("R04", "2028-05-14", { teams: 2, size: 2 });
  const membersBefore = Object.entries(await memberFlags()).filter(([id, on]) => on && id !== paidM.id).length;
  // The deadline passes.
  await q("UPDATE monthly_subscriptions SET payment_deadline = now() - interval '1 minute' WHERE id = $1", [sub.id]);
  const ran = await waitFor(async () => Boolean((await one("SELECT transition_at FROM monthly_subscriptions WHERE id = $1", [sub.id])).transition_at));
  state("R04 deadline change-over ran by itself", true, ran);
  state("R04 after the deadline: payer kept, non-payers (admin too) became one-timers", "true · false · false · false",
    [await member(paidM), await member(signedM), await member(silentM), await member(W().admin2)].join(" · "));
  state("R04 admin role untouched by the change-over", "admin", (await one("SELECT role FROM players WHERE id = $1", [W().admin2.id])).role);
  state("R04 admin who lost membership still runs the club", 200, (await (await admin2())("GET", "/api/admin", undefined, { raw: true })).status);
  for (const p of [signedM, silentM, W().admin2]) state(`R04 ${p.name} told once about the lapse`, 1, (await notices(p, { kind: "subscription_lapsed", subscriptionId: sub.id })).length);
  state("R04 paying member not told", 0, (await notices(paidM, { kind: "subscription_lapsed", subscriptionId: sub.id })).length);
  const view = (await (await admin())("GET", `/api/admin?subscriptionId=${sub.id}`)).subscription;
  state("R04 admin view: overdue signup marked, change-over summary = every member who didn't pay", `overdue · ${membersBefore}`,
    `${view.signups.find((s) => s.player_id === signedM.id)?.payment_state} · ${view.transition_summary?.lapsed?.length}`);
  state("R04 change-over logged exactly once", 1, await countAudit("subscription_deadline_transition", sub.id));

  // Late payment: membership back at once, and open rounds re-derived.
  await register(m, signedM);
  state("R04 lapsed member registers as a one-timer", false, (await reg(m.id, signedM)).payment_confirmed);
  const ss = await signupOf(signedM);
  await (await admin())("PATCH", `/api/admin/subscriptions/${sub.id}/signups/${ss.id}`, { paid: true });
  state("R04 late payment restores membership", true, await member(signedM));
  state("R04 … and the open round treats them as a member again (paid)", true, (await reg(m.id, signedM)).payment_confirmed);
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/unpublish`);
  await (await admin())("DELETE", `/api/admin/subscriptions/${sub.id}`);
  for (const p of [...W().members, W().admin, W().admin2]) await setPlayer(p, { is_monthly_member: true });
});

test("D3: two API processes and a restart — the change-over still runs exactly once", async () => {
  test.setTimeout(60_000);
  const sub = await newMonth(2028, 6, 40);
  for (const p of W().members.slice(0, 3)) await setPlayer(p, { is_monthly_member: true });
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 864e5).toISOString() });
  // A second API process on the same database, ticking fast — like a second
  // instance, or the same server restarting while the deadline passes.
  const second = spawn("node", ["server/index.js"], {
    env: { ...process.env, API_PORT: "3996", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", SUBSCRIPTION_DEADLINE_TICK_MS: "150" }, stdio: "ignore"
  });
  try {
    await waitFor(async () => (await fetch("http://127.0.0.1:3996/api/health").catch(() => null))?.ok, 15000);
    await q("UPDATE monthly_subscriptions SET payment_deadline = now() - interval '1 minute' WHERE id = $1", [sub.id]);
    await waitFor(async () => Boolean((await one("SELECT transition_at FROM monthly_subscriptions WHERE id = $1", [sub.id])).transition_at));
    await new Promise((r) => setTimeout(r, 2500)); // let both processes tick several more times
    state("R04 two processes racing: change-over logged exactly once", 1, await countAudit("subscription_deadline_transition", sub.id));
    state("R04 … and each lapsed member told exactly once", "1,1,1",
      (await Promise.all(W().members.slice(0, 3).map(async (p) => (await notices(p, { kind: "subscription_lapsed", subscriptionId: sub.id })).length))).join());
  } finally {
    second.kill();
  }
  // A process starting after the change-over (a restart) doesn't run it again.
  const third = spawn("node", ["server/index.js"], { env: { ...process.env, API_PORT: "3997", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", SUBSCRIPTION_DEADLINE_TICK_MS: "150" }, stdio: "ignore" });
  try {
    await waitFor(async () => (await fetch("http://127.0.0.1:3997/api/health").catch(() => null))?.ok, 15000);
    await new Promise((r) => setTimeout(r, 3000));
    state("R04 restart after the change-over: not run again", 1, await countAudit("subscription_deadline_transition", sub.id));
  } finally {
    third.kill();
  }
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/unpublish`);
  await (await admin())("DELETE", `/api/admin/subscriptions/${sub.id}`);
  for (const p of [...W().members, W().admin, W().admin2]) await setPlayer(p, { is_monthly_member: true });
});

// ── Screens ──
test("player: one payment card with what, how much and a direct link; subscription card pays directly", async ({ page }) => {
  const m = await round("R04", "2028-07-02", { teams: 2, size: 2, price: 33 });
  const ps = await oneTimers(W().ones.slice(0, 4), 0);
  for (const p of ps) await register(m, p);
  const sub = await newMonth(2028, 7, 40);
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(Date.now() + 3 * 864e5).toISOString() });
  await (await apiAs(ps[0].phone))("POST", `/api/subscriptions/${sub.id}/signup`);
  await login(page, ps[0].phone);
  const card = page.locator("#home-payment");
  const text = await card.innerText();
  await shot(page, "r04-payment-card");
  state("R04 payment card: round and subscription as separate lines with amounts", true, /תשלום על המחזור/.test(text) && /₪33|33 ₪|33₪/.test(text.replace(/\s/g, "")) && /תשלום המנוי/.test(text) && /עד /.test(text));
  state("R04 payment card links straight to the club's links", "https://pay.example.test/round", await card.locator("[data-payment=match] a").getAttribute("href"));
  const subCard = page.locator("#home-subscription");
  state("R04 subscription card has its own pay button and deadline", true,
    (await subCard.getByRole("link", { name: /לתשלום המנוי/ }).count()) === 1 && /לשלם עד/.test(await subCard.innerText()));
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/unpublish`);
  await (await admin())("DELETE", `/api/admin/subscriptions/${sub.id}`);
});

test("admin payments sheet: groups by money state; approval survives a lost response; reversal explains and restores", async ({ page }) => {
  const m = await round("R04", "2028-07-09", { teams: 2, size: 2, price: 30 });
  const ps = await oneTimers(W().ones.slice(4, 8), 0);
  await q("UPDATE players SET credits = 1 WHERE id = $1", [ps[3].id]);
  for (const p of ps) await register(m, p);
  await adminHome(page);
  await page.getByRole("button", { name: /^תשלומים/ }).click();
  const s = sheet(page);
  await s.getByText("לא שילמו", { exact: false }).first().waitFor();
  const t = await s.innerText();
  await shot(page, "r04-payments-sheet");
  state("R04 sheet shows unpaid / paid by credit groups", true, /לא שילמו/.test(t) && /שילמו בזיכוי/.test(t) && /מכוסים במנוי/.test(t));

  // The approval reaches the server but the answer is lost (network drop).
  const target = ps[0];
  const regId = (await reg(m.id, target)).id;
  let dropped = false;
  await page.route(`**/api/admin/registrations/${regId}`, async (route) => {
    if (!dropped && route.request().method() === "PATCH") { dropped = true; await route.fetch(); return route.abort("connectionreset"); }
    return route.continue();
  });
  const row = s.locator(".li", { hasText: target.name });
  await row.getByRole("button", { name: "שולם" }).click();
  await page.waitForTimeout(1500);
  state("R04 lost response: the approval was saved anyway", true, (await reg(m.id, target)).payment_confirmed);
  // The admin retries from what the screen now shows — nothing doubles.
  const retry = await (await admin())("PATCH", `/api/admin/registrations/${regId}`, { payment_confirmed: true }, { raw: true });
  state("R04 retry after the drop: accepted, logged once", "200 · 1", `${retry.status} · ${await countAudit("payment_confirmed", regId)}`);
  await page.unroute(`**/api/admin/registrations/${regId}`);

  // Reverse the credit-paid seat from the sheet: the confirm says the credit returns.
  await page.reload();
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.getByRole("button", { name: /^תשלומים/ }).click();
  await sheet(page).getByRole("button", { name: `ביטול התשלום של ${ps[3].name}` }).click();
  const c = page.locator(".sheet", { hasText: "לבטל את התשלום" }).last();
  const ct = await c.innerText();
  state("R04 reversal confirm explains the credit returns and the seat stays", true, /הזיכוי יחזור/.test(ct) && /נשמרים|נשאר/.test(ct));
  await swipe(page, c);
  await page.waitForTimeout(1000);
  state("R04 reversed from the sheet: credit back, unpaid", "1 · false", `${await credits(ps[3])} · ${(await reg(m.id, ps[3])).payment_confirmed}`);
  await invariants(m.id, "payments sheet");
});

test("admin subscription screen: preview before publishing, deadline, paid / pending / overdue", async ({ page }) => {
  const sub = await newMonth(2028, 8, 40);
  await adminHome(page);
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "מנוי" }).click();
  await page.locator(".hscroll .kpi", { hasText: "אוגוסט 2028" }).click();
  const overview = await page.locator("#sub-overview").innerText();
  state("R04 overview says which month is next and what to do", true, /החודש הבא/.test(overview) && /הצעד הבא/.test(overview));
  await page.getByRole("button", { name: "פרסום החודש" }).click();
  const pv = page.locator("#publish-preview");
  await pv.waitFor();
  const text = await pv.innerText();
  await shot(page, "r04-publish-preview");
  state("R04 preview: members at risk by name, the deadline, price and consequences", true,
    /יאבדו מנוי אם לא ישלמו/.test(text) && text.includes(W().admin2.name) && /מועד אחרון לתשלום/.test(text) && /הפרסום לא משנה אף מנוי/.test(text) && /₪/.test(text));
  await swipe(page, page.locator(".sheet", { has: pv }));
  await page.waitForTimeout(1200);
  const saved = await one("SELECT status, payment_deadline FROM monthly_subscriptions WHERE id = $1", [sub.id]);
  state("R04 published from the preview with a deadline", "open · deadline", `${saved.status} · ${saved.payment_deadline ? "deadline" : "none"}`);
  const deadlineLine = await page.locator("#sub-deadline").innerText();
  state("R04 deadline shown on the month", true, /לשלם עד/.test(deadlineLine));
  await (await admin())("POST", `/api/admin/subscriptions/${sub.id}/unpublish`);
  await (await admin())("DELETE", `/api/admin/subscriptions/${sub.id}`);
});
