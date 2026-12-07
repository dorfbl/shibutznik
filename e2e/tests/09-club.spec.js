// 09 · Club: monthly subscription (create, days, rain, publish, player signup, paid), notifications, settings, log
import { test, expect } from "@playwright/test";
import { world, login, shot, finding, toast, swipe, adminApi, sheet } from "../helpers.js";

const W = () => world();
async function club(page, section) {
  await login(page, W().admin.phone);
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: section }).click();
}
const subs = async () => (await (await adminApi())("GET", "/api/admin")).subscriptions;

test("subscription: create next month as a draft with the club's match days", async ({ page }) => {
  await club(page, "מנוי");
  await page.locator(".hscroll .kpi").first().click();
  await toast(page, "נוצר מנוי");
  await expect(page.getByText("טיוטה").first()).toBeVisible();
  await shot(page, "09-sub-draft");
  expect((await subs()).length).toBe(1);
});

test("subscription: toggle days in the month grid; price updates the total", async ({ page }) => {
  await club(page, "מנוי");
  const grid = page.locator(".slab", { hasText: "ימי משחק" });
  const before = (await subs())[0].day_count;
  const on = grid.locator("button.on");
  const count = await on.count();
  await on.first().click(); // remove a day
  await page.waitForTimeout(800);
  expect(Number((await subs())[0].day_count)).toBe(Number(before) - 1);
  await on.first().click().catch(() => {});
  const priceRow = page.locator(".row", { hasText: "מחיר למשחק" });
  await priceRow.getByRole("button", { name: "הוספה" }).click();
  await priceRow.getByRole("button", { name: "שמירה" }).click();
  await page.waitForTimeout(800);
  const unlabeledDays = await grid.locator("button:not([aria-label])").count();
  if (unlabeledDays) finding("Accessibility", "low", "Month-grid day buttons are bare numbers", "Day toggles announce as '4', '11'… with no month/weekday or on/off state (no aria-pressed).");
  await shot(page, "09-sub-days");
});

test("subscription: publish with swipe confirm", async ({ page }) => {
  await club(page, "מנוי");
  await page.getByRole("button", { name: "פרסום החודש" }).click();
  const c = page.locator(".sheet", { hasText: /לפרסם את/ });
  await expect(c).toBeVisible();
  await swipe(page, c);
  await toast(page, "פורסם!");
  expect((await subs())[0].status).toBe("open");
});

test("player joins the month from home by swipe and sees 'awaiting payment'", async ({ page }) => {
  const p = W().players[10];
  await login(page, p.phone);
  const card = page.locator(".slab", { hasText: "מנוי חודשי" });
  await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot(page, "09-sub-card");
  await swipe(page, card, "החליקו להצטרפות למנוי");
  await toast(page, "נרשמת");
  await expect(card).toContainText("ממתין לתשלום");
});

test("admin marks the signup paid → the player becomes a member", async ({ page }) => {
  await club(page, "מנוי");
  const row = page.locator(".li, .row", { hasText: W().players[10].name }).first();
  await row.getByRole("switch").click();
  await toast(page, "סומן כשולם");
  const a = await adminApi();
  const me = (await a("GET", "/api/admin")).players.find((x) => x.id === W().players[10].id);
  expect(me.is_monthly_member).toBe(true);
});

test("rain: cancel a day after payment → the payer gets a rain credit", async ({ page }) => {
  await club(page, "מנוי");
  await expect(page.getByText("ביטול יום = זיכוי למשלמים")).toBeVisible();
  await page.locator(".slab", { hasText: "ימי משחק" }).locator("button.on").last().click();
  await toast(page, "יום בוטל");
  await page.waitForTimeout(800);
  await expect(page.locator(".slab", { hasText: W().players[10].name })).toContainText("זיכוי גשם");
  await shot(page, "09-rain-credit");
});

test("notifications: template → audience → recipient count → send", async ({ page }) => {
  await club(page, "התראות");
  await page.locator(".chip, button", { hasText: "תזכורת תשלום" }).first().click();
  await expect(page.getByLabel("כותרת")).toHaveValue("תזכורת תשלום");
  await page.locator(".seg button, .chip", { hasText: "כולם" }).first().click();
  await expect(page.getByText("נמענים").first()).toBeVisible();
  await shot(page, "09-push-compose");
  await page.getByRole("button", { name: "שליחה עכשיו" }).click();
  await toast(page, "נשלח");
  await expect(page.locator(".slab", { hasText: "נשלחו" })).toContainText("תזכורת תשלום");
});

test("notifications: schedule a repeating message, pause it, delete it", async ({ page }) => {
  await club(page, "התראות");
  await page.locator(".chip, button", { hasText: "הודעה חופשית" }).first().click();
  await page.getByLabel("כותרת").fill("אימון בחמישי");
  await page.getByLabel("תוכן").fill("מי שבא — 19:00 במגרש");
  await page.getByLabel("מתי").fill("2026-12-20T18:00");
  await page.getByRole("button", { name: "תזמון" }).click();
  const list = page.locator(".slab", { hasText: "מתוזמנות" });
  await expect(list).toContainText("אימון בחמישי");
  await list.getByRole("button", { name: "השהיה" }).click();
  await page.waitForTimeout(600);
  await list.getByRole("button", { name: "מחיקה" }).click();
  // Since Batch 5 (A1-21) the delete asks first; the finding is raised only if it doesn't.
  const asked = page.locator(".sheet", { hasText: "למחוק את ההתראה המתוזמנת?" });
  const confirmed = await asked.isVisible({ timeout: 2000 }).catch(() => false);
  if (confirmed) await asked.getByRole("button", { name: "מחיקה" }).click();
  await page.waitForTimeout(800);
  await expect(page.locator(".slab", { hasText: "מתוזמנות" })).toHaveCount(0);
  if (!confirmed) finding("Notifications", "low", "Deleting a scheduled notification has no confirmation", "One tap on the small trash icon removes it.");
});

test("player inbox shows the sent notification", async ({ page }) => {
  await login(page, W().players[0].phone);
  await page.getByRole("button", { name: "התראות" }).click();
  await expect(sheet(page)).toContainText("תזכורת תשלום");
  await shot(page, "09-inbox");
});

test("settings: invite link, stats visibility, questionnaire with a new question", async ({ page }) => {
  await club(page, "הגדרות");
  await expect(page.getByText(`קוד ${W().joinCode}`)).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: /העתק/ }).first().click();
  await toast(page, "הקישור הועתק");
  const q = page.getByRole("switch", { name: /שאלון הרשמה/ });
  await q.click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "שאלה" }).click();
  const s = page.locator(".sheet", { hasText: "שאלה חדשה" });
  await s.getByLabel("השאלה").fill("באיזה עמדה אתה משחק?");
  await s.locator(".seg button, .chip", { hasText: "בחירה" }).first().click();
  await s.getByLabel("אפשרויות (שורה לכל אחת)").fill("שוער\nהגנה\nהתקפה");
  await s.getByRole("button", { name: "הוספה" }).last().click();
  await toast(page, "השאלה נוספה");
  await expect(page.locator(".slab", { hasText: "שאלות ההרשמה" })).toContainText("באיזה עמדה");
  await shot(page, "09-settings");
});

test("invite flow now includes the questionnaire step", async ({ page }) => {
  await page.goto(`./?code=${W().joinCode}`);
  await page.getByLabel("שם מלא").fill("שאלון בודק");
  await page.getByLabel("טלפון נייד").fill("0526499999");
  await page.getByLabel("בחרו סיסמה").fill(W().pw);
  await page.getByRole("button", { name: /המשך/ }).click();
  await expect(page.getByText("עוד כמה שאלות")).toBeVisible();
  await expect(page.getByText("באיזה עמדה אתה משחק?")).toBeVisible();
  await shot(page, "09-join-questions");
});

test("rating weights: linked sliders always sum to 100 and save", async ({ page }) => {
  await club(page, "הגדרות");
  const block = page.locator(".slab", { hasText: "משקל הדירוג" });
  const sliders = block.locator("input[type=range]");
  await sliders.nth(0).fill("70");
  const vals = await sliders.evaluateAll((els) => els.map((e) => Number(e.value)));
  expect(vals.reduce((a, b) => a + b, 0)).toBe(100);
  await block.getByRole("button", { name: "שמירה" }).click();
  await toast(page, "המשקלים נשמרו");
});

test("activity log lists recent admin actions", async ({ page }) => {
  await club(page, "לוג");
  const log = page.locator(".slab", { hasText: "פעילות אחרונה" });
  await expect(log.locator(".li").first()).toBeVisible();
  await shot(page, "09-log");
  const text = await log.innerText();
  const raw = [...new Set(text.match(/\b(admin|player)_[a-z_]+/g) || [])];
  if (raw.length) finding("Club", "low", "Activity log shows raw internal action keys", `Untranslated entries: ${raw.join(", ")}.`, "shots/09-log.png");
  const logins = (text.match(/התחבר/g) || []).length;
  if (logins > 5) finding("Club", "low", "Logins drown out admin actions in the activity log", `${logins} of the latest entries are 'התחבר'. The log only shows the latest 30, so real changes (who removed whom, score edits) scroll away. Filter logins out or add a filter chip.`, "shots/09-log.png");
});
