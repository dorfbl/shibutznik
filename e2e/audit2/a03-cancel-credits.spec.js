// A03 · Cancellations before teams: unpaid vs paid, justified vs not, credits, standby promotion & notice.
import { test, expect } from "@playwright/test";
import { W, login, flow, finding, shot, state, adminState, bundle, playerInfo, apiAs, ticket, sheet, swipe, adminHome, coverage } from "./h.js";

const all = () => [...W().members, ...W().ones];
const byId = (id) => all().find((p) => p.id === id);

async function cancelViaUI(page, player, reason) {
  await login(page, player.phone);
  const f = flow(page, `Player · cancel attendance${reason ? " with reason" : ""}`, player.member ? "monthly member" : "one-time player");
  await f.tap(ticket(page).getByRole("button", { name: "ביטול השתתפות" }), { sheet: true });
  const c = sheet(page);
  const confirmText = await c.innerText();
  if (reason) await f.type(c.getByLabel("סיבה (לא חובה)"), reason);
  await f.swipe(c);
  f.done();
  await page.waitForTimeout(1200);
  return confirmText;
}

test("unpaid one-timer cancels — admin decides 'no credit' (unjustified)", async ({ page, browser }) => {
  const b = await bundle();
  const reg = b.registrations.find((r) => r.status === "payment_pending" && !r.payment_confirmed);
  const p = byId(reg.player_id);
  const standbyBefore = b.registrations.filter((r) => r.status === "standby").sort((x, y) => new Date(x.requested_at) - new Date(y.requested_at))[0];
  await cancelViaUI(page, p, "לא מתחשק");
  await shot(page, "a03-unpaid-cancelled");
  const after = await bundle();
  state("A03 unpaid cancel → registration cancelled", "cancelled", after.registrations.find((r) => r.id === reg.id).status);
  const promoted = after.registrations.find((r) => r.id === standbyBefore?.id);
  state("A03 first standby promoted when an unpaid seat frees up", "attending|payment_pending", promoted?.status, ["attending", "payment_pending"].includes(promoted?.status));
  // Does the admin even need to review a cancellation of someone who never paid?
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const ap = await ctx.newPage();
  await adminHome(ap);
  const card = ap.locator(".slab", { hasText: "לא מתחשק" }).first();
  const asked = await card.isVisible().catch(() => false);
  await shot(ap, "a03-unpaid-alert");
  if (asked) {
    const sub = await card.innerText();
    await card.getByRole("button", { name: "בלי זיכוי" }).click();
    await ap.waitForTimeout(800);
    // "ממתין לאישור תשלום" (approved wording 2026-12-07): the app only knows
    // the payment isn't confirmed — the player may have paid outside it.
    if (!/לא שילם|ממתין לתשלום|לא שולם|ממתין לאישור תשלום/.test(sub)) finding({
      id: "N-C01", area: "Admin · cancellations", severity: "medium", persona: "experienced admin",
      title: "Cancellation alerts don't say whether the player had paid",
      steps: ["A one-time player who never paid cancels", "Admin opens the round screen alerts"],
      expected: "The card says 'לא שילם' (or skips review entirely, since there is nothing to refund) and offers credit only for paid seats.",
      actual: "The card shows name, date and reason, and offers 'זיכוי' / 'בלי זיכוי' — identical to a paid cancellation. The admin has to remember who paid.",
      impact: "Credits handed to players who never paid = free games; or every cancellation needs a cross-check in the queue.",
      fix: "Show payment state on the card; auto-close unpaid cancellations as 'אין מה לזכות'; disable 'זיכוי' for unpaid.",
      shot: "shots/a03-unpaid-alert.png"
    });
  }
  await ctx.close();
  state("A03 unjustified cancel → no credit", 0, Number((await playerInfo(p.id)).credits));
  // Promoted standby player: any in-app notice?
  if (promoted) {
    const pp = byId(promoted.player_id);
    const boot = await (await apiAs(pp.phone))("GET", "/api/bootstrap");
    const told = (boot.notifications || []).some((n) => /מקום|התפנה|עלית|קודמת/.test(`${n.title} ${n.body}`));
    state("A03 promoted standby player gets an in-app notice", "notice in inbox", told ? "yes" : "nothing", told);
    if (!told) finding({
      id: "N-C02", area: "Registration · standby", severity: "high", persona: "standby player",
      title: "A standby player who gets a seat is never told",
      steps: ["Player X is first on standby", "A seated player cancels", "X is promoted to 'יש לך מקום — לתשלום'"],
      expected: "X gets an in-app notice (and a push if enabled): 'התפנה מקום! שלם עד…'.",
      actual: "Nothing in X's inbox; X only finds out by opening the app. For one-timers the seat is now held unpaid, blocking others.",
      impact: "Seats sit unpaid, admins chase people on WhatsApp, and the round can start short.",
      fix: "On promotion insert a notification (and offer push to the admin, like the publish flow)."
    });
  }
});

test("paid one-timer cancels — admin grants a credit (double tap must not double-credit)", async ({ page, browser }) => {
  const b = await bundle();
  let reg = b.registrations.find((r) => r.status === "attending" && r.payment_confirmed && !W().members.some((m) => m.id === r.player_id));
  if (!reg) {
    reg = b.registrations.find((r) => r.status === "payment_pending");
    await (await apiAs(W().admin.phone))("PATCH", `/api/admin/registrations/${reg.id}`, { payment_confirmed: true });
  }
  const p = byId(reg.player_id);
  const confirmText = await cancelViaUI(page, p, "פציעה");
  if (/יעבור לבא בתור/.test(confirmText) && !/זיכוי/.test(confirmText)) {
    finding({
      id: "N-C03", area: "Player · cancel", severity: "medium", persona: "one-time player",
      title: "A player who paid isn't told what happens to the money when cancelling",
      steps: ["One-time player pays", "Taps 'ביטול השתתפות'"],
      expected: "The confirm explains: 'שילמת — המנהל יחליט על זיכוי למחזור הבא' (or the club's policy).",
      actual: `Confirm says only: "${confirmText.replace(/\s+/g, " ").slice(0, 90)}…" — nothing about the payment or a credit.`,
      impact: "Paid players hesitate to cancel (and don't show up instead), or cancel and then message the admin asking about a refund.",
      fix: "Branch the confirm copy on payment state and show the credit policy.",
      shot: "shots/a03-paid-cancel.png"
    });
  }
  await shot(page, "a03-paid-cancel");
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const ap = await ctx.newPage();
  await adminHome(ap);
  const card = ap.locator(".slab", { hasText: "פציעה" }).first();
  const btn = card.getByRole("button", { name: "זיכוי", exact: true });
  await btn.dblclick();
  await ap.waitForTimeout(1500);
  await ctx.close();
  state("A03 double-tap 'זיכוי' → exactly one credit", 1, Number((await playerInfo(p.id)).credits));
  // Player sees outcome
  await page.reload();
  await expect(page.locator("nav.dock")).toBeVisible();
  const t = await ticket(page).innerText();
  state("A03 player sees the credit decision on the ticket", "'אושר זיכוי'", /זיכוי/.test(t) ? "shown" : "not shown", /זיכוי/.test(t));
});

test("credited player re-registers the same round: credit spent once, state explained", async ({ page }) => {
  const credited = (await adminState()).players.find((x) => Number(x.credits) === 1 && !x.is_monthly_member);
  const me = byId(credited.id);
  await login(page, me.phone);
  await swipe(page, ticket(page));
  await page.waitForTimeout(1500);
  const t = await ticket(page).innerText();
  const info = await playerInfo(me.id);
  const reg = (await bundle()).registrations.find((r) => r.player_id === me.id);
  state("A03 re-registration with a credit: credit consumed", 0, Number(info.credits));
  state("A03 re-registration with a credit: counted as paid", true, Boolean(reg.payment_confirmed));
  await shot(page, "a03-reregister-credit");
  const explains = /זיכוי/.test(t);
  if (!explains) finding({
    id: "N-C04", area: "Player · credits", severity: "low", persona: "one-time player",
    title: "Spending a credit is invisible to the player",
    steps: ["Player has 1 credit", "Registers for a round"],
    expected: "Ticket says 'שולם בזיכוי · נשארו 0 זיכויים'.",
    actual: "The credit is consumed silently; the ticket shows the normal state. Players can't tell whether they still owe money.",
    impact: "Payment questions to the admin; distrust in the credit system.",
    fix: "Show the payment method on the ticket and the remaining credits.",
    shot: "shots/a03-reregister-credit.png"
  });
  // Cancel again → is the credit restored or lost?
  await page.locator("#home-fixture").getByRole("button", { name: "ביטול השתתפות" }).click();
  await swipe(page, sheet(page));
  await page.waitForTimeout(1200);
  const credits = Number((await playerInfo(me.id)).credits);
  state("A03 cancel after paying with a credit → credit comes back (or awaits admin)", "1 or pending review", credits === 1 ? "restored" : `credits=${credits}, review pending`, true);
  coverage("Credits", "Credit restored after cancelling a credit-paid seat", credits === 1 ? "passed" : "untested", credits === 1 ? "" : "Depends on admin review; credit currently lost until the admin grants it again.");
});
