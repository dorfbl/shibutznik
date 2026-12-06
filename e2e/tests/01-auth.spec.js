// 01 · Sign-in, invite join, approval, logout
import { test, expect } from "@playwright/test";
import { world, login, watchConsole, shot, finding, closeSheet, sheet } from "../helpers.js";


test("login screen: CTA disabled until a valid mobile + password", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("./");
  await expect(page.getByText("SQUADIO").first()).toBeVisible();
  const cta = page.locator("button.big-cta");
  await expect(cta).toBeDisabled();
  await page.getByLabel("טלפון").fill("0312345678");
  await page.getByLabel("סיסמה").fill("x");
  await expect(page.getByText("מספר נייד ישראלי בלבד")).toBeVisible();
  await expect(cta).toBeDisabled();
  await page.getByLabel("טלפון").fill("abc05-26");
  await expect(page.getByLabel("טלפון")).toHaveValue("0526"); // digits only
  await shot(page, "01-login");
  expect(errors).toEqual([]);
});

test("wrong password shows an inline error and keeps the form", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("טלפון").fill(world().players[0].phone);
  await page.getByLabel("סיסמה").fill("wrong-pass");
  await page.locator("button.big-cta").click();
  const err = page.locator(".app").getByText(/סיסמה|שגוי|לא נכון/).last();
  await expect(err).toBeVisible();
  await expect(page.getByLabel("טלפון")).toHaveValue(world().players[0].phone);
  await shot(page, "01-login-error");
});

test("pending (unapproved) player cannot get in and is told why", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("טלפון").fill(world().pending[0].phone);
  await page.getByLabel("סיסמה").fill(world().pw);
  await page.locator("button.big-cta").click();
  await expect(page.locator("nav.dock")).toHaveCount(0);
  const msg = await page.locator(".app").innerText();
  if (!/אישור|ממתין|מנהל/.test(msg)) finding("Auth", "medium", "Pending player gets an unclear login error", msg.slice(-120));
  await shot(page, "01-login-pending");
});

test("invite link: newcomer joins through the 2-step flow", async ({ page }) => {
  const w = world();
  await page.goto(`./?code=${w.joinCode}`);
  await expect(page.getByText(/הזמנה ל־/)).toContainText("מכבי בדיקות");
  await shot(page, "01-join");
  const cta = page.locator("button.big-cta");
  await expect(cta).toBeDisabled();
  await page.getByLabel("שם מלא").fill(w.newcomer.name);
  await page.getByLabel("טלפון נייד").fill(w.newcomer.phone);
  await page.getByLabel("בחרו סיסמה").fill("12");
  await expect(page.getByText("לפחות 4 תווים")).toBeVisible();
  await page.getByLabel("בחרו סיסמה").fill(w.pw);
  await page.getByLabel("מי הביא אותך? (לא חובה)").fill("דניאל כהן");
  await cta.click();
  await expect(page.getByText("הבקשה נשלחה!")).toBeVisible({ timeout: 10_000 });
  await shot(page, "01-join-done");
});

test("invite link with an existing phone is refused politely", async ({ page }) => {
  const w = world();
  await page.goto(`./?code=${w.joinCode}`);
  await page.getByLabel("שם מלא").fill("כפול");
  await page.getByLabel("טלפון נייד").fill(w.players[1].phone);
  await page.getByLabel("בחרו סיסמה").fill(w.pw);
  await page.locator("button.big-cta").click();
  await expect(page.getByText(/כבר רשום/)).toBeVisible();
});

test("bad invite code: the user is told the link is invalid", async ({ page }) => {
  await page.goto("./?code=NOPE00");
  await page.waitForTimeout(1500);
  const text = await page.locator(".app").innerText();
  await shot(page, "01-join-badcode");
  if (!/לא תקין|לא נמצא|שגוי|פג/.test(text)) finding("Auth", "medium", "Invalid invite code has no clear message", text.replace(/\s+/g, " ").slice(0, 160), "shots/01-join-badcode.png");
});

test("admin approves the join request from the alerts card", async ({ page }) => {
  const w = world();
  await login(page, w.admin.phone);
  await expect(page.locator(".seg").first()).toContainText("שחקנים");
  const card = page.locator(".slab", { hasText: w.newcomer.name }).first();
  await expect(card).toBeVisible();
  await shot(page, "01-admin-join-alert");
  await card.getByRole("button", { name: "אישור" }).click();
  await expect(page.locator(".toasts")).toContainText("אושר");
  await expect(page.locator(".slab", { hasText: w.newcomer.name })).toHaveCount(0);
});

test("approved newcomer logs in, lands on home, then logs out", async ({ page }) => {
  const w = world();
  const errors = watchConsole(page);
  await login(page, w.newcomer.phone);
  await expect(page.locator("nav.dock button[aria-current=true]")).toContainText("בית");
  await page.getByRole("button", { name: "הפרופיל שלי" }).click();
  await expect(sheet(page)).toContainText("הפרופיל שלי");
  await shot(page, "01-profile");
  await sheet(page).getByRole("button", { name: "התנתקות" }).click();
  await expect(page.locator("button.big-cta")).toBeVisible();
  expect(errors).toEqual([]);
});

test("theme toggle switches day/night and survives a reload", async ({ page }) => {
  await login(page, world().players[2].phone);
  await page.getByRole("button", { name: "הפרופיל שלי" }).click();
  const t = sheet(page).getByRole("switch").filter({ hasText: /מצב/ }).first();
  await t.click();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme || document.documentElement.className);
  await closeSheet(page);
  await page.reload();
  await expect(page.locator("nav.dock")).toBeVisible();
  const after = await page.evaluate(() => document.documentElement.dataset.theme || document.documentElement.className);
  expect(after).toBe(theme);
  await shot(page, "01-day-theme");
  // restore
  await page.getByRole("button", { name: "הפרופיל שלי" }).click();
  await sheet(page).getByRole("switch").filter({ hasText: /מצב/ }).first().click();
});
