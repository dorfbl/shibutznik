// A07 · Subscription months: create → publish → signup → approve → revoke → cancel → rollover (Jan → Feb). Credit double-spend.
import { test, expect } from "@playwright/test";
import { W, login, flow, finding, shot, state, adminState, apiAs, playerInfo, swipe, adminHome, sheet, toast, coverage, apiFixture } from "./h.js";

const subs = async () => (await adminState()).subscriptions;
async function clubSub(page) {
  await adminHome(page);
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "מנוי" }).click();
}

test("January: create, publish; a member signs up from home; admin approves the payment", async ({ page, browser }) => {
  await clubSub(page);
  const f = flow(page, "Admin · prepare & publish a subscription month", "experienced admin");
  await f.tap(page.locator(".hscroll .kpi").first());
  await page.waitForTimeout(1000);
  await f.tap(page.getByRole("button", { name: "פרסום החודש" }), { sheet: true });
  const c = page.locator(".sheet", { hasText: /לפרסם את/ });
  const warning = await c.innerText();
  await f.swipe(c);
  await page.waitForTimeout(1000);
  f.done();
  const jan = (await subs())[0];
  state("A07 first month published", "open", jan.status);
  // Member signs up
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const pp = await ctx.newPage();
  const m = W().members[2];
  await login(pp, m.phone);
  const pf = flow(pp, "Member · join the monthly subscription", "monthly member");
  const card = pp.locator(".slab", { hasText: "מנוי חודשי" });
  await pf.swipe(card, "החליקו להצטרפות למנוי");
  await pp.waitForTimeout(1000);
  pf.done();
  const cardText = await card.innerText();
  await shot(pp, "a07-member-signed");
  const showsHowToPay = /https?:|לתשלום|קישור|ביט|פייבוקס/.test(cardText) && /₪/.test(cardText);
  state("A07 after signing up the member sees amount + how to pay", "amount and a way to pay", showsHowToPay ? "yes" : cardText.replace(/\s+/g, " ").slice(0, 90), showsHowToPay);
  // The link is a button whose address is in its href (visible text never
  // contains a URL) — look for the link itself. (Used to test the card's text.)
  const payLink = await card.locator("a[href^='https://']").count();
  if (!payLink) finding({
    id: "N-G01", area: "Subscription · payment", severity: "medium", persona: "monthly member",
    title: "After joining the monthly subscription there's no way to pay from the app",
    steps: ["Admin publishes the month", "Member swipes 'הצטרפות למנוי'"],
    expected: "The card shows the amount and the payment link right away (the admin configured links per number of days).",
    actual: "The card shows 'ממתין לתשלום'; the link appears only after the admin sends it manually from the signups list (or a WhatsApp). The member has no next step.",
    impact: "Payment delays every month; one more manual task per member for the admin.",
    fix: "Show the matching payment link immediately when the club has one configured.",
    shot: "shots/a07-member-signed.png"
  });
  await ctx.close();
  // Admin approves
  await clubSub(page);
  const af = flow(page, "Admin · approve one subscription payment", "experienced admin");
  const row = page.locator(".li", { hasText: m.name }).first();
  await af.tap(row.getByRole("switch"));
  await toast(page, "סומן כשולם");
  af.done();
  state("A07 paid signup → member flag on", true, Boolean((await playerInfo(m.id)).is_monthly_member));
});

test("revoking a payment approval by mistake — is membership revoked too?", async ({ page }) => {
  const m = W().members[2];
  await clubSub(page);
  const row = page.locator(".li", { hasText: m.name }).first();
  await row.getByRole("switch").click();
  await page.waitForTimeout(1000);
  const asked = await page.locator(".sheet", { hasText: /בטוח|לבטל/ }).isVisible().catch(() => false);
  const flag = Boolean((await playerInfo(m.id)).is_monthly_member);
  state("A07 un-ticking 'paid' removes membership (or asks first)", "asked, or member=false", `asked=${asked}, member=${flag}`, asked || flag === false);
  if (!asked) finding({
    id: "N-G02", area: "Subscription · payment", severity: "medium", persona: "experienced admin",
    title: "Un-marking a paid subscription is a single unconfirmed tap",
    steps: ["Signup is marked paid", "Admin taps the same switch again (easy to hit while scrolling the list)"],
    expected: "Confirm 'לבטל את התשלום של X? המנוי יבוטל'.",
    actual: `Flips immediately; member flag is now ${flag}. Credits used for the discount${flag ? " are not returned" : " — unclear"}.`,
    impact: "Money state of a member changes by accident with no trace for the player.",
    fix: "Confirm on un-pay; log it in the activity log with the amount."
  });
  // put it back — with the confirmation (N-G02 fix) nothing changed yet, so
  // just dismiss it; without one, flip the switch back as before.
  if (asked) await page.keyboard.press("Escape");
  else await row.getByRole("switch").click();
  await page.waitForTimeout(800);
});

test("unpaid member cancels the signup; paid member cannot", async ({ page }) => {
  const a = W().members[3];
  const api = await apiAs(a.phone);
  const jan = (await subs())[0];
  await api("POST", `/api/subscriptions/${jan.id}/signup`);
  await login(page, a.phone);
  const card = page.locator(".slab", { hasText: "מנוי חודשי" });
  await card.getByRole("button", { name: "ביטול הרשמה" }).click();
  await page.locator(".sheet").getByRole("button", { name: "ביטול הרשמה" }).click();
  await page.waitForTimeout(1000);
  const still = (await adminState()).subscriptions.find((s) => s.id === jan.id);
  const signedUp = (still?.signups || []).some((s) => s.player_id === a.id);
  state("A07 unpaid member cancelled the subscription signup", false, signedUp);
  const paid = W().members[2];
  await login(page, paid.phone);
  const paidCard = await page.locator(".slab", { hasText: "מנוי חודשי" }).innerText();
  state("A07 paid member has no cancel button", "no 'ביטול הרשמה'", /ביטול הרשמה/.test(paidCard) ? "button shown" : "hidden", !/ביטול הרשמה/.test(paidCard));
});

test("rollover to February: non-payers lose membership; the admin is warned before", async ({ page }) => {
  await clubSub(page);
  await page.locator(".hscroll .kpi").first().click(); // next month
  await page.waitForTimeout(1000);
  const before = (await adminState()).players.filter((p) => p.is_monthly_member).map((p) => p.id);
  await page.getByRole("button", { name: "פרסום החודש" }).click();
  const c = page.locator(".sheet", { hasText: /לפרסם את/ });
  const text = await c.innerText();
  await shot(page, "a07-publish-feb-warning");
  const names = /\d+ מנויים|ה(ם|ן) יוסרו|ייהפכו/.test(text);
  await swipe(page, c);
  await page.waitForTimeout(1200);
  const after = (await adminState()).players.filter((p) => p.is_monthly_member).map((p) => p.id);
  const lost = before.filter((id) => !after.includes(id));
  state("A07 February publish keeps January payers as members", "member[2] kept", after.includes(W().members[2].id) ? "kept" : "lost", after.includes(W().members[2].id));
  // D3 (approved 2026-12-06): publishing no longer resets anyone — members keep
  // membership until the month's payment deadline; the change-over at the
  // deadline is covered in r04. (This check used to expect ">0 reset".)
  state("A07 February publish keeps every member until the payment deadline (D3)", "0 reset", `${lost.length} reset`, lost.length === 0);
  if (!names) finding({
    id: "N-G03", area: "Subscription · rollover", severity: "high", persona: "experienced admin",
    title: "Publishing a new month silently downgrades every unpaid member",
    steps: ["January has 8 members, 1 paid", "Admin publishes February"],
    expected: `The confirm says how many and who: '${lost.length} מנויים לא שילמו על ינואר ויהפכו לחד־פעמיים' with the names.`,
    actual: `Generic warning text; ${lost.length} members (including long-time ones and both admins) lost their member status in one swipe. They now see 'תשלום' on the next round.`,
    impact: "Members are asked to pay per round by surprise; the admin learns from angry messages.",
    fix: "List affected names in the confirm; offer 'השאר כמנויים' for selected people; notify affected members.",
    shot: "shots/a07-publish-feb-warning.png"
  });
  const admins = [W().admin.id, W().admin2.id].filter((id) => lost.includes(id)).length;
  state("A07 admins are not downgraded by a rollover", 0, admins);
});

test("one credit cannot pay for two rounds registered at the same moment", async () => {
  const p = W().ones[12];
  const a = await apiAs(W().admin.phone);
  await a("PATCH", `/api/admin/players/${p.id}`, { credits: 1 });
  const r3 = await apiFixture({ title: "מחזור 3", date: "2026-12-22", teams: 2, size: 1 });
  const r4 = await apiFixture({ title: "מחזור 4", date: "2026-12-29", teams: 2, size: 1 });
  // fill so both have open seats: size 1 × 2 teams = 2 seats; register one other first
  await (await apiAs(W().ones[13].phone))("POST", `/api/matches/${r3.id}/register`, { attending: true });
  await (await apiAs(W().ones[13].phone))("POST", `/api/matches/${r4.id}/register`, { attending: true });
  const api = await apiAs(p.phone);
  await Promise.all([r3, r4].map((m) => api("POST", `/api/matches/${m.id}/register`, { attending: true }, { raw: true })));
  const b3 = await a("PATCH", `/api/admin/matches/${r3.id}`, {});
  const b4 = await a("PATCH", `/api/admin/matches/${r4.id}`, {});
  const paid = [b3, b4].filter((b) => b.registrations.find((r) => r.player_id === p.id)?.payment_confirmed).length;
  const credits = Number((await playerInfo(p.id)).credits);
  const ok = state("A07 1 credit + 2 simultaneous registrations → only one paid by credit", "1 paid, credits 0", `${paid} paid, credits ${credits}`, paid <= 1 && credits >= 0);
  if (!ok) finding({
    id: "N-G04", area: "Credits · integrity", severity: "high", persona: "one-time player",
    title: "One credit pays for two rounds when registrations race",
    steps: ["Player has 1 credit", "Registers for two upcoming rounds at the same moment (two tabs / double tap)"],
    expected: "Only one registration is marked paid by the credit.",
    actual: `${paid} registrations paid, credits now ${credits}.`,
    impact: "Free games; credit balance goes wrong.", fix: "Decrement credits with `UPDATE … SET credits = credits - 1 WHERE credits > 0 RETURNING` inside the registration transaction."
  });
  // tidy: delete the helper rounds so the next specs see round 2 as active
  await a("DELETE", `/api/admin/matches/${r3.id}`, { confirm: true });
  await a("DELETE", `/api/admin/matches/${r4.id}`, { confirm: true });
});
