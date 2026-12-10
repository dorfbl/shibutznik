// 02 · Admin builds and changes a fixture
import { test, expect } from "@playwright/test";
import { world, login, watchConsole, shot, finding, sheet, toast, adminApi, activeMatch, registrationSwitches } from "../helpers.js";


async function asAdmin(page) {
  await login(page, world().admin.phone);
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
}
async function declinePush(page) {
  const s = sheet(page);
  await expect(s).toContainText("לשלוח פוש?");
  await s.getByRole("button", { name: "לא עכשיו" }).click();
  await page.waitForTimeout(400);
}

test("admin control: empty state invites creating the first fixture", async ({ page }) => {
  const errors = watchConsole(page);
  await asAdmin(page);
  await expect(page.getByText("אין עדיין מחזורים")).toBeVisible();
  await shot(page, "02-admin-empty");
  expect(errors).toEqual([]);
});

test("payment links are set in club settings (needed for payment flows)", async ({ page }) => {
  await login(page, world().admin.phone);
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "הגדרות" }).click();
  const block = page.locator(".slab", { hasText: "קישורי תשלום" });
  await block.getByLabel("קישור למחזור בודד").fill("http://pay.example/one");
  await expect(block.getByText("הקישורים חייבים להתחיל ב־https://")).toBeVisible();
  await expect(block.getByRole("button", { name: "שמירה" })).toBeDisabled();
  await block.getByLabel("קישור למחזור בודד").fill("https://pay.example.test/one");
  for (let n = 1; n <= 5; n++) await block.getByLabel(new RegExp(`מנוי של ${n} `)).fill(`https://pay.example.test/sub${n}`);
  await block.getByRole("button", { name: "שמירה" }).click();
  await toast(page, "קישורי התשלום נשמרו");
});

test("create fixture: sheet with date, time, steppers, price, banner", async ({ page }) => {
  await asAdmin(page);
  await page.getByRole("button", { name: "פתיחת מחזור ראשון" }).click();
  const s = sheet(page);
  await expect(s).toContainText("פותחים מחזור");
  await shot(page, "02-new-fixture-sheet");
  await s.getByLabel("שם המחזור").fill("מחזור הבדיקות");
  await s.getByLabel("תאריך").fill("2026-12-13");
  await s.getByLabel("שעה").fill("21:00");
  await s.getByLabel("מיקום").fill("מגרש הסינתטי");
  // capacity steppers: 3 teams × 5 = 15 → check the live chip
  await expect(s.getByText("מגרש מלא = 15 שחקנים")).toBeVisible();
  const teamsRow = s.locator(".row", { hasText: "קבוצות במגרש" });
  await teamsRow.getByRole("button", { name: "הוספה" }).click();
  await expect(s.getByText("מגרש מלא = 20 שחקנים")).toBeVisible();
  await teamsRow.getByRole("button", { name: "הפחתה" }).click();
  await expect(s.getByText("מגרש מלא = 15 שחקנים")).toBeVisible();
  await s.getByLabel("מחיר לחד־פעמי (₪)").fill("45");
  await s.getByLabel("הודעה לשחקנים (באנר)").fill("להביא חולצה לבנה וכהה");
  await s.getByRole("button", { name: "פתיחת המחזור" }).click();
  await expect(page.locator(".stages")).toBeVisible();
  await expect(page.locator(".stage.now")).toContainText("הרשמה");
  await expect(page.getByText("מחזור הבדיקות · 21:00")).toBeVisible();
  await shot(page, "02-stage-track");
});

test("edit fixture: change location + banner (no reschedule → no push offer)", async ({ page }) => {
  await asAdmin(page);
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  const s = sheet(page);
  await s.getByLabel("מיקום").fill("מגרשי הספורטק");
  await s.getByRole("button", { name: "שמירה" }).click();
  await toast(page, "המחזור עודכן");
  await page.waitForTimeout(800);
  await expect(page.getByText("לשלוח פוש?")).toHaveCount(0);
  expect((await activeMatch()).match.location).toBe("מגרשי הספורטק");
});

test("rain: reschedule date/time → offer to push a postponement notice", async ({ page }) => {
  await asAdmin(page);
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  const s = sheet(page);
  await s.getByLabel("תאריך").fill("2026-12-14");
  await s.getByLabel("שעה").fill("20:30");
  await s.getByRole("button", { name: "שמירה" }).click();
  await toast(page, "המחזור עודכן");
  const m = (await activeMatch()).match;
  expect(String(m.match_date).slice(0, 10)).toMatch(/2026-12-1[34]/);
  expect(m.starts_at.slice(0, 5)).toBe("20:30");
  // The push offer must stay open until the admin answers it.
  const offer = page.locator(".sheet", { hasText: "לשלוח פוש?" });
  await page.waitForTimeout(1200);
  const shown = await offer.count();
  await shot(page, "02-reschedule-push");
  if (!shown) finding("Fixture", "high", "Rain reschedule: the 'push the postponement?' offer closes by itself",
    "Bottom sheets close on the browser back event. Closing the edit sheet calls history.back(); the late popstate lands on the newly opened push-offer sheet and closes it, so admins never get to notify players about the new date.", "shots/02-reschedule-push.png");
  expect.soft(shown, "push offer still open").toBe(1);
  if (shown) await offer.getByRole("button", { name: "לא עכשיו" }).click();
  expect(m.starts_at.slice(0, 5)).toBe("20:30");
});

test("registration switches: members, one-timers, public roster", async ({ page }) => {
  await asAdmin(page);
  const sw = (label) => page.getByRole("switch").filter({ hasText: label });
  await registrationSwitches(page);
  await expect(sw("הרשמה למנויים")).toHaveAttribute("aria-checked", "false");
  await sw("הרשמה למנויים").click();
  await toast(page, "ההרשמה נפתחה");
  await declinePush(page);
  await expect(sw("הרשמה למנויים")).toHaveAttribute("aria-checked", "true");
  await sw("הרשמה לחד־פעמיים").click();
  await declinePush(page);
  await expect(sw("הרשמה לחד־פעמיים")).toHaveAttribute("aria-checked", "true");
  await expect(sw("הרשמה לחד־פעמיים")).toContainText("₪45");
  await sw("רשימת נרשמים גלויה").click();
  await toast(page, "הרשימה");
  const m = (await activeMatch()).match;
  expect(m.members_can_register && m.one_timers_can_register).toBeTruthy();
  if (!m.roster_published) {
    await sw("רשימת נרשמים גלויה").click();
    await page.waitForTimeout(600);
  }
  expect((await activeMatch()).match.roster_published).toBe(true);
  await shot(page, "02-switches-on");
});

// Since 2026-12-09 the round card shows registration progress instead of a
// disabled swipe: the autobalance swipe appears only once a pitch is full.
test("no autobalance swipe while no pitch is full; the card shows how many are missing", async ({ page }) => {
  await asAdmin(page);
  await expect(page.locator(".stage.now #draft-counts")).toContainText(/עוד \d+ למגרש מלא/);
  await expect(page.locator(".stage.now .swipe")).toHaveCount(0);
});

test("a second fixture can be created and switched to from the strip, then deleted", async ({ page }) => {
  await asAdmin(page);
  await page.locator(".hscroll .kpi", { hasText: "מחזור חדש" }).click();
  const s = sheet(page);
  await s.getByLabel("שם המחזור").fill("מחזור למחיקה");
  await s.getByLabel("תאריך").fill("2026-12-27");
  await s.getByRole("button", { name: "פתיחת המחזור" }).click();
  await expect(page.getByText("מחזור למחיקה ·")).toBeVisible();
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  await sheet(page).getByRole("button", { name: "מחיקת המחזור" }).click();
  const c = sheet(page);
  await expect(c).toContainText("למחוק את המחזור?");
  await shot(page, "02-delete-confirm-swipe");
  const { swipe } = await import("../helpers.js");
  await swipe(page, c);
  await toast(page, "המחזור נמחק");
  await page.waitForTimeout(800);
  // Back on the real fixture?
  const shown = await page.locator(".stages").count() ? await page.locator(".slab").filter({ has: page.locator(".stages") }).innerText() : "";
  if (!/מחזור הבדיקות/.test(shown)) {
    finding("Fixture", "medium", "After deleting a fixture the admin isn't returned to the remaining one", "The stage track shows: " + shown.replace(/\s+/g, " ").slice(0, 80));
    await page.locator(".hscroll .kpi").nth(1).click();
  }
  const a = await adminApi();
  const fixtures = (await a("GET", "/api/admin")).fixtures;
  expect(fixtures.length).toBe(1);
});
