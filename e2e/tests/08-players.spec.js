// 08 · Players admin: filters, search, approve/reject, ratings, member, role, credits, notes, paging, delete
import { test, expect } from "@playwright/test";
import { world, login, shot, finding, toast, swipe, adminApi } from "../helpers.js";

const W = () => world();
async function panel(page) {
  await login(page, W().admin.phone);
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await expect(page.getByLabel(/חיפוש בין \d+ שחקנים/)).toBeVisible();
}
const player = async (id) => (await (await adminApi())("GET", "/api/admin")).players.find((p) => p.id === id);
const sheetOf = (page, name) => page.locator(".sheet", { hasText: name }).last();

test("players panel: pending filter is preselected when requests wait", async ({ page }) => {
  await panel(page);
  // Filter chips show their count since Batch 5 ("ממתינים · 2").
  await expect(page.locator(".chip.on")).toHaveText(/^ממתינים/);
  await expect(page.locator("button.li")).toHaveCount(2);
  await shot(page, "08-pending");
});

test("approve one pending player from their sheet", async ({ page }) => {
  await panel(page);
  await page.locator("button.li", { hasText: W().pending[0].name }).click();
  const s = sheetOf(page, W().pending[0].name);
  await s.getByRole("button", { name: "אישור הצטרפות" }).click();
  await toast(page, "השחקן אושר");
  expect((await player(W().pending[0].id)).status).toBe("active");
});

test("search by name and by phone; filters", async ({ page }) => {
  await panel(page);
  await page.locator(".chip", { hasText: "כולם" }).click();
  const q = page.getByLabel(/חיפוש בין/);
  await q.fill("מזרחי");
  await expect(page.locator("button.li")).toHaveCount(1);
  await q.fill(W().players[4].phone);
  await expect(page.locator("button.li")).toHaveCount(1);
  await expect(page.locator("button.li")).toContainText(W().players[4].name);
  await q.fill("");
  await page.locator(".chip", { hasText: "מנויים" }).click();
  const members = await page.locator("button.li").count();
  expect(members).toBeGreaterThanOrEqual(8);
  await page.locator(".chip", { hasText: "כולם" }).click();
  await expect(page.getByRole("button", { name: /^עוד \d+/ })).toBeVisible();
  await page.getByRole("button", { name: /^עוד \d+/ }).click();
  expect(await page.locator("button.li").count()).toBeGreaterThan(20);
});

test("rate a player: steppers + bar + live rating, save", async ({ page }) => {
  await panel(page);
  await page.locator(".chip", { hasText: "כולם" }).click();
  const p = W().players[2];
  const before = await player(p.id);
  await page.getByLabel(/חיפוש בין/).fill(p.name);
  await page.locator("button.li", { hasText: p.name }).click();
  const s = sheetOf(page, p.name);
  const attackRow = s.locator(".row.between", { hasText: "התקפה" });
  await attackRow.getByRole("button", { name: "הוספה" }).click();
  await attackRow.getByRole("button", { name: "הוספה" }).click();
  await shot(page, "08-player-sheet");
  await s.getByRole("button", { name: "שמירת דירוג" }).click();
  await toast(page, "הדירוג נשמר");
  expect((await player(p.id)).attack).toBe(Math.min(20, before.attack + 2));
});

test("toggle monthly member, set role, give credits, add a note", async ({ page }) => {
  await panel(page);
  await page.locator(".chip", { hasText: "כולם" }).click();
  const p = W().players[12];
  await page.getByLabel(/חיפוש בין/).fill(p.name);
  await page.locator("button.li", { hasText: p.name }).click();
  const s = sheetOf(page, p.name);
  await s.getByRole("switch", { name: /מנוי חודשי/ }).click();
  await toast(page, "סומן כמנוי");
  await s.locator(".seg button", { hasText: "עוזר" }).click();
  await toast(page, "התפקיד עודכן");
  const credits = s.locator(".row.between", { hasText: "זיכויים" });
  await credits.getByRole("button", { name: "הוספה" }).click();
  await page.waitForTimeout(700);
  await s.getByLabel("הערה חדשה").fill("שוער מצוין, להעדיף מגרש בכיר");
  await s.getByRole("button", { name: "הוספת הערה" }).click();
  await expect(s).toContainText("שוער מצוין");
  const after = await player(p.id);
  expect(after.is_monthly_member).toBe(true);
  expect(after.role).toBe("stats_admin");
  expect(after.credits).toBeGreaterThanOrEqual(1);
  await shot(page, "08-player-edited");
});

test("assistant (stats admin) sees the admin dock tab", async ({ page }) => {
  await login(page, W().players[12].phone);
  await expect(page.locator("nav.dock")).toContainText("ניהול");
});

test("reject and then permanently delete a pending player (swipe)", async ({ page }) => {
  await panel(page);
  const pend = W().pending[1];
  await page.locator("button.li", { hasText: pend.name }).click();
  const s = sheetOf(page, pend.name);
  await s.getByRole("button", { name: "דחייה" }).click();
  await toast(page, "נדחה");
  // Batch 7 (decision of 2026-12-08): "הסרה מהמועדון" archives players with history and deletes
  // for good only a player with no record at all — like this rejected join request.
  await s.getByRole("button", { name: "הסרה מהמועדון" }).click();
  const c = page.locator(".sheet", { hasText: `למחוק את ${pend.name}?` });
  await expect(c).toContainText("אין לו היסטוריה במועדון");
  await expect(c).toBeVisible();
  await swipe(page, c);
  await toast(page, "השחקן נמחק");
  expect(await player(pend.id)).toBeUndefined();
});
