// A02 · Concurrency: last-seat race, duplicate registration, two admins on one fixture, stale admin views.
import { test, expect } from "@playwright/test";
import { W, login, finding, shot, state, adminState, bundle, apiRegister, apiAs, ticket, swipe, sheet, toast, adminHome, coverage, patchMatch } from "./h.js";

const seated = (b) => b.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status));

test("race for the last seat: two players swipe at the same moment", async ({ browser }) => {
  const m = (await adminState()).activeMatch.match;
  const a = await apiAs(W().admin.phone);
  await patchMatch(m.id, { roster_published: true });
  const w = W();
  for (const p of [...w.members, ...w.ones.slice(0, 6)]) await apiRegister(m.id, p); // 14 of 15
  const [p1, p2] = [w.ones[6], w.ones[7]];
  const ctxs = await Promise.all([1, 2].map(() => browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" })));
  const pages = await Promise.all(ctxs.map((c) => c.newPage()));
  await login(pages[0], p1.phone); await login(pages[1], p2.phone);
  // Both see a seat available
  for (const pg of pages) await expect(ticket(pg).locator(".swipe")).toBeVisible();
  await Promise.all(pages.map((pg) => swipe(pg, ticket(pg))));
  await Promise.all(pages.map((pg) => pg.waitForTimeout(2500)));
  const b = await bundle(m.id);
  const s = seated(b).length;
  const r1 = b.registrations.find((r) => r.player_id === p1.id)?.status;
  const r2 = b.registrations.find((r) => r.player_id === p2.id)?.status;
  const ok = state("A02 last-seat race: seats never exceed capacity (15)", "15 seated, 1 standby", `${s} seated · ${p1.name}=${r1} · ${p2.name}=${r2}`, s === 15 && [r1, r2].includes("standby"));
  const texts = await Promise.all(pages.map((pg) => ticket(pg).innerText()));
  await shot(pages[0], "a02-race-p1"); await shot(pages[1], "a02-race-p2");
  if (!ok) finding({
    id: "N-B01", area: "Registration · concurrency", severity: "critical", persona: "one-time player",
    title: "Two players racing for the last seat can both get it",
    steps: ["Fill a 15-seat round to 14", "Two one-time players swipe 'אני מגיע' at the same moment"],
    expected: "Exactly one gets the 15th seat; the other lands on standby with a clear message.",
    actual: `${s} players hold seats (${p1.name}: ${r1}, ${p2.name}: ${r2}).`,
    impact: "Over-booked pitch: an extra player turns up expecting to play (and may have paid).",
    fix: "Take a row lock on the match (SELECT … FOR UPDATE) or a serializable transaction around register + rebalance.",
    shot: "shots/a02-race-p1.png"
  });
  // Each loser/winner must see their real state
  const loser = r1 === "standby" ? 0 : 1;
  const loserSees = /המתנה/.test(texts[loser]);
  state("A02 race loser is told they're on standby", "ticket says 'המתנה'", loserSees ? "yes" : texts[loser].replace(/\s+/g, " ").slice(0, 80), loserSees);
  for (const c of ctxs) await c.close();
});

test("duplicate registration requests create one registration", async () => {
  const m = (await adminState()).activeMatch.match;
  const p = W().ones[8];
  const api = await apiAs(p.phone);
  await Promise.all([1, 2, 3].map(() => api("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true })));
  const regs = (await bundle(m.id)).registrations.filter((r) => r.player_id === p.id);
  const ok = state("A02 triple-tap register → one registration", 1, regs.length);
  if (!ok) finding({ id: "N-B02", area: "Registration · concurrency", severity: "high", persona: "one-time player",
    title: "Repeated register requests create duplicate registrations", steps: ["Send the register request 3× in parallel (double-tap on a slow network)"],
    expected: "One registration.", actual: `${regs.length} registrations for the same player.`, impact: "Player counted twice in the queue.", fix: "Unique (match_id, player_id) + ON CONFLICT." });
});

test("two admins edit the same round at once: no silent lost update", async ({ browser }) => {
  const w = W();
  const ctxs = await Promise.all([1, 2].map(() => browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" })));
  const [A, B] = await Promise.all(ctxs.map((c) => c.newPage()));
  await adminHome(A, w.admin); await adminHome(B, w.admin2);
  await B.getByRole("button", { name: "עריכת מחזור" }).click();
  // A changes the place; B (form opened before A saved) changes the price.
  // Since Batch 3 (D4) a round with registrants changes its place through
  // "דחייה" — A uses that, as a plain venue change without reconfirmation.
  await A.getByRole("button", { name: "דחייה" }).click();
  const pp = A.locator(".sheet", { hasText: "תאריך חדש" });
  await pp.getByLabel("מקום").fill("אולם הספורט החדש");
  await pp.getByRole("switch").filter({ hasText: "לבקש אישור הגעה מחדש" }).click();
  await pp.getByRole("button", { name: "דחיית המחזור" }).click();
  await toast(A, "המחזור נדחה");
  await sheet(B).getByLabel("מחיר לחד־פעמי (₪)").fill("35");
  await sheet(B).getByRole("button", { name: "שמירה" }).click();
  await toast(B, "המחזור עודכן");
  const m = (await adminState()).activeMatch.match;
  const ok = state("A02 two admins: both edits survive", "place='אולם הספורט החדש', price=35", `place='${m.location}', price=${m.one_time_price}`, m.location === "אולם הספורט החדש" && Number(m.one_time_price) === 35);
  await shot(B, "a02-two-admins");
  if (!ok) finding({
    id: "N-B03", area: "Admin · concurrency", severity: "high", persona: "two admins",
    title: "Two admins editing a round: the second save silently undoes the first",
    steps: ["Admin A and admin B both open 'עריכת מחזור' on the same round", "A changes the location and saves", "B changes only the price and saves"],
    expected: "Both changes kept, or B is warned that the round changed since they opened it.",
    actual: `Final location is '${m.location}' — A's change was overwritten by B's stale form (the sheet sends every field, not just the changed ones). No warning.`,
    impact: "Venue/time changes can be reverted without anyone noticing; players get to the wrong place.",
    fix: "Send only changed fields, and reject saves whose `updated_at` is older than the server's (409 + 'המחזור השתנה, רעננו')."
  });
  // Stale view: A marks a payment; does B's queue reflect it without a manual reload?
  const pend = (await bundle()).registrations.find((r) => r.status === "payment_pending");
  if (pend) {
    await B.locator("button.li", { hasText: "נרשמים ותור" }).click();
    const rowB = B.locator(".sheet button.li", { hasText: pend.player_name });
    await expect(rowB).toContainText("ממתין");
    await (await apiAs(w.admin.phone))("PATCH", `/api/admin/registrations/${pend.id}`, { payment_confirmed: true });
    await B.waitForTimeout(12_000);
    const stale = /ממתין/.test(await rowB.innerText());
    state("A02 second admin's open queue reflects a payment within 12s", "updated", stale ? "still shows ממתין לתשלום" : "updated", !stale);
    if (stale) finding({
      id: "N-B04", area: "Admin · freshness", severity: "medium", persona: "two admins",
      title: "Admin screens never refresh on their own",
      steps: ["Admin B opens the queue", "Admin A (or a player) changes something — marks a payment, cancels", "Wait 12 seconds on B's screen"],
      expected: "B's view updates (poll or refresh on focus), as the live screen already does every 8s.",
      actual: "B still sees the old status and can act on it (e.g. mark paid again, send a second payment link).",
      impact: "Two organisers on match day work from different truths; duplicate reminders and wrong decisions.",
      fix: "Poll /api/admin every ~10s while visible and refresh on window focus; show 'עודכן לפני Xש׳'.",
      shot: "shots/a02-stale-queue.png"
    });
    await shot(B, "a02-stale-queue");
  }
  for (const c of ctxs) await c.close();
});
