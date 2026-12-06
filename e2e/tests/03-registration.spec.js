// 03 · Player registration: swipe to register, standby, payment, not-coming, cancel + credit
import { test, expect } from "@playwright/test";
import { world, login, watchConsole, shot, finding, sheet, toast, swipe, apiAs, activeMatch, tab } from "../helpers.js";

const W = () => world();
const P = (i) => W().players[i];
const ticket = (page) => page.locator("#home-fixture");

async function apiRegister(i) {
  const m = (await activeMatch()).match;
  const api = await apiAs(P(i).phone);
  return api("POST", `/api/matches/${m.id}/register`, { attending: true });
}
const regOf = async (i) => (await activeMatch()).registrations.find((r) => r.player_id === P(i).id);

test("home ticket before registering: date flip, banner, swipe-to-register", async ({ page }) => {
  const errors = watchConsole(page);
  await login(page, P(0).phone);
  const t = ticket(page);
  await expect(t).toContainText("עוד לא נרשמת");
  await expect(t).toContainText("להביא חולצה לבנה וכהה");
  await expect(t).toContainText("מגרשי הספורטק");
  await expect(t.locator(".swipe")).toBeVisible();
  await shot(page, "03-ticket-open");
  expect(errors).toEqual([]);
});

test("a half-hearted swipe snaps back and registers nothing", async ({ page }) => {
  await login(page, P(0).phone);
  const t = ticket(page);
  const knob = t.locator(".knob");
  const b = await knob.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x - 60, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  expect(await regOf(0)).toBeUndefined();
  await expect(t).toContainText("עוד לא נרשמת");
});

test("first member to register (pitch not full yet) lands on standby", async ({ page }) => {
  await login(page, P(0).phone);
  await swipe(page, ticket(page));
  // Remediated (A1-13): the rule is unchanged (standby until 15 register),
  // but the player is told "registered — the pitch opens at 15 (1/15)",
  // not that they're on a waiting list.
  await toast(page, "נרשמת!");
  const text = await ticket(page).innerText();
  await shot(page, "03-first-on-standby");
  expect((await regOf(0)).status).toBe("standby");
  if (/ברשימת ההמתנה|בתור ההמתנה/.test(text)) finding("Registration", "medium", "The first registrants are told they're on the waiting list",
    "Until 15 players register no pitch exists, so the 1st–14th players see 'נרשמת! אתה ברשימת ההמתנה' — even monthly members. Correct per the rules, but it reads like they didn't get in. Suggest wording such as 'נרשמת · ממתינים למגרש מלא (x/15)'.", "shots/03-first-on-standby.png");
  await expect(ticket(page)).toContainText("המגרש נפתח כשיהיו 15 נרשמים");
  expect(text).not.toMatch(/ברשימת ההמתנה|בתור ההמתנה/);
});

test("15th registrant opens the pitch: one-timer gets 'יש מקום!' and the payment step", async ({ page }) => {
  for (let i = 1; i <= 13; i++) await apiRegister(i);
  await login(page, P(14).phone);
  await swipe(page, ticket(page));
  await expect(page.locator(".celebrate")).toContainText("יש מקום!");
  await shot(page, "03-celebrate-seat");
  await page.waitForTimeout(1500);
  await expect(ticket(page)).toContainText("יש לך מקום!");
  expect((await regOf(14)).status).toBe("payment_pending");
  await shot(page, "03-payment-pending");
});

test("the early member is now in: path complete + seat ring", async ({ page }) => {
  await login(page, P(0).phone);
  await expect(ticket(page)).toContainText("אתה בפנים");
  await expect(ticket(page).locator(".seat-ring")).toBeVisible();
  await expect(ticket(page).getByRole("button", { name: "ביטול השתתפות" })).toBeVisible();
  await shot(page, "03-in");
});

test("'not coming this time' is recorded and shown", async ({ page }) => {
  await login(page, P(15).phone);
  await ticket(page).getByRole("button", { name: "לא מגיע הפעם" }).click();
  await toast(page, "סימנת שלא תגיע");
  await expect(ticket(page)).toContainText("לא מגיע הפעם");
  expect((await regOf(15)).status).toBe("not_attending");
  const canUndo = await ticket(page).locator(".swipe").count();
  if (!canUndo) finding("Registration", "medium", "No way to change your mind after 'not coming'", "Once a player taps 'לא מגיע הפעם' the ticket no longer offers registration.");
});

test("overflow registrants go to the waiting list with their position", async ({ page }) => {
  await apiRegister(16);
  await apiRegister(17);
  await login(page, P(17).phone);
  await expect(ticket(page)).toContainText("ברשימת ההמתנה");
  await expect(ticket(page)).toContainText("#2 בתור ההמתנה");
  await shot(page, "03-standby-position");
});

test("roster tab shows who's coming and the ordered waiting list", async ({ page }) => {
  await login(page, P(17).phone);
  await tab(page, "הרכב");
  await expect(page.getByText("15 שחקנים")).toBeVisible();
  await expect(page.getByText("רשימת המתנה · לפי סדר")).toBeVisible();
  await shot(page, "03-roster");
});

test("member cancels with a reason (swipe confirm) → first standby is promoted", async ({ page }) => {
  await login(page, P(3).phone);
  await ticket(page).getByRole("button", { name: "ביטול השתתפות" }).click();
  const c = sheet(page);
  await expect(c).toContainText("לבטל את ההגעה?");
  await c.getByLabel("סיבה (לא חובה)").fill("פציעה בברך");
  await shot(page, "03-cancel-sheet");
  await swipe(page, c);
  await toast(page, "הביטול נשלח");
  await expect(ticket(page)).toContainText("ביטלת");
  const r3 = await regOf(3);
  expect(r3.status).toBe("cancelled");
  expect(r3.cancellation_reason).toBe("פציעה בברך");
  const r16 = await regOf(16);
  expect(["attending", "payment_pending"]).toContain(r16.status);
});

test("admin handles the cancellation from alerts → credit granted", async ({ page }) => {
  await login(page, W().admin.phone);
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  const card = page.locator(".slab", { hasText: "פציעה בברך" }).first();
  await expect(card).toContainText(P(3).name);
  await shot(page, "03-cancel-alert");
  await card.getByRole("button", { name: "זיכוי", exact: true }).click();
  await toast(page, "ניתן זיכוי");
  await expect(page.locator(".slab", { hasText: "פציעה בברך" })).toHaveCount(0);
});

test("cancelled member sees the review outcome and the credit in the profile", async ({ page }) => {
  await login(page, P(3).phone);
  await expect(ticket(page)).toContainText("אושר זיכוי");
  await page.getByRole("button", { name: "הפרופיל שלי" }).click();
  await expect(sheet(page)).toContainText("1 זיכויים");
});

test("one-timer with a seat sees the payment card once the admin sends the link", async ({ page }) => {
  const r = await regOf(14);
  const admin = await apiAs(W().admin.phone);
  await admin("POST", `/api/admin/registrations/${r.id}/payment-link`, {});
  await login(page, P(14).phone);
  const card = page.locator(".slab, .ticket").filter({ hasText: /תשלום|לתשלום/ }).first();
  await expect(card).toBeVisible();
  await expect(page.locator("a[href^='https://pay.example.test']")).toBeVisible();
  await shot(page, "03-payment-card");
});
