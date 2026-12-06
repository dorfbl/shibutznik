// 04 · Admin queue: paid, payment link, reorder, add, replace with standby, to standby, promote, remove, restore
import { test, expect } from "@playwright/test";
import { world, login, shot, finding, sheet, toast, activeMatch } from "../helpers.js";

const W = () => world();
const P = (i) => W().players[i];
const regOf = async (id) => (await activeMatch()).registrations.find((r) => r.player_id === id);

async function openQueue(page) {
  await login(page, W().admin.phone);
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await page.getByRole("button", { name: "ניהול רשימת הנרשמים" }).click();
  const s = page.locator(".sheet", { hasText: "הנרשמים" });
  await expect(s).toBeVisible();
  return s;
}
const row = (s, name) => s.locator("button.li", { hasText: name });
async function view(s, label) { await s.locator(".seg button", { hasText: label }).click(); }

test("queue sheet: segments with live counts and capacity in the header", async ({ page }) => {
  const s = await openQueue(page);
  await expect(s).toContainText("15/15 מקומות");
  await expect(s.locator(".seg")).toContainText("במגרש · 15");
  await expect(s.locator(".seg")).toContainText("המתנה · 1");
  await expect(s.locator(".seg")).toContainText("יצאו · 2");
  await shot(page, "04-queue");
});

test("mark a one-timer as paid from the queue", async ({ page }) => {
  const s = await openQueue(page);
  await row(s, P(8).name).click();
  await s.getByRole("button", { name: "שולם" }).click();
  await toast(page, "שולם");
  await expect(row(s, P(8).name)).toContainText("מאושר");
  expect((await regOf(P(8).id)).status).toBe("attending");
});

test("payment link: stamp it, then decline the push — the queue must stay open", async ({ page }) => {
  const s = await openQueue(page);
  await row(s, P(9).name).click();
  await s.getByRole("button", { name: "קישור" }).click();
  await toast(page, "קישור התשלום מופיע אצל השחקן");
  const c = page.locator(".sheet", { hasText: `לשלוח פוש ל${P(9).name}?` });
  await expect(c).toBeVisible();
  await shot(page, "04-link-push-offer");
  await c.getByRole("button", { name: "לא צריך" }).click();
  await page.waitForTimeout(1000);
  const open = await page.locator(".sheet", { hasText: "הנרשמים" }).count();
  if (!open) finding("Queue", "high", "Answering a confirm inside a sheet also closes the parent sheet",
    "After 'לא צריך' on the payment-link push offer the whole queue sheet closed. Closing the inner sheet calls history.back(); the parent sheet's popstate listener receives it and closes too. Admins lose their place after every confirm.", "shots/04-link-push-offer.png");
  expect.soft(open, "queue still open after the confirm").toBe(1);
});

test("reorder: move a player down one spot", async ({ page }) => {
  const s = await openQueue(page);
  const before = (await activeMatch()).registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at)).map((r) => r.player_id);
  const idx = before.indexOf(P(1).id);
  await row(s, P(1).name).click();
  await s.getByRole("button", { name: "למטה" }).click();
  await page.waitForTimeout(800);
  const after = (await activeMatch()).registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at)).map((r) => r.player_id);
  expect(after.indexOf(P(1).id)).toBe(idx + 1);
  await expect(s.locator("button.li").nth(idx + 1)).toContainText(P(1).name);
});

test("add a player from the club to the waiting list", async ({ page }) => {
  const s = await openQueue(page);
  await s.getByRole("button", { name: "הוספה" }).click();
  const add = page.locator(".sheet", { hasText: "מי מצטרף?" });
  await add.locator(".seg button", { hasText: "להמתנה" }).click();
  await add.getByLabel("חיפוש שחקן").fill("רון");
  await shot(page, "04-add-player");
  await add.locator("button.li", { hasText: W().newcomer.name }).click();
  await toast(page, "נוסף");
  await page.waitForTimeout(1000);
  const stillOpen = await page.locator(".sheet", { hasText: "הנרשמים" }).count();
  expect.soft(stillOpen, "queue still open after adding").toBe(1);
  const a = await activeMatch();
  const nc = a.registrations.find((r) => r.player_name === W().newcomer.name);
  expect(nc?.status).toBe("standby");
});

test("replace: standby player takes a seated player's place (outgoing leaves)", async ({ page }) => {
  const s = await openQueue(page);
  await view(s, "המתנה");
  await row(s, P(17).name).click();
  await s.getByRole("button", { name: "מחליף מישהו" }).click();
  await expect(s).toContainText(`בחרו את מי ${P(17).name} מחליף`);
  await shot(page, "04-replace-pick");
  await row(s, P(5).name).click();
  const c = page.locator(".sheet", { hasText: `${P(17).name} נכנס במקום ${P(5).name}` });
  await expect(c).toBeVisible();
  await c.getByRole("button", { name: "יוצא מהמחזור" }).click();
  await toast(page, "ההחלפה בוצעה");
  expect(["attending", "payment_pending"]).toContain((await regOf(P(17).id)).status);
  expect((await regOf(P(5).id)).status).toBe("cancelled");
});

test("move a seated player to standby, then promote the next in line", async ({ page }) => {
  const s = await openQueue(page);
  await row(s, P(6).name).click();
  await s.getByRole("button", { name: "להמתנה" }).click();
  await toast(page, "הועבר להמתנה");
  await page.waitForTimeout(800);
  const st = (await regOf(P(6).id)).status;
  if (st !== "standby") finding("Queue", "high", "'Move to standby' is silently undone for members / paid players",
    "The admin gets the toast 'הועבר להמתנה', but GET /api/admin re-runs the queue rebalance on every load (server/index.js:888). A member counts as paid and paid standby players take free seats first, so the player is put straight back on the pitch.");
  expect.soft(st, "player stays on standby").toBe("standby");
  await view(s, "המתנה");
  await s.locator("button.li").first().click();
  await s.getByRole("button", { name: "קידום" }).click();
  await toast(page, "קודם למגרש");
  const seated = (await activeMatch()).registrations.filter((r) => ["attending", "payment_pending"].includes(r.status)).length;
  expect.soft(seated).toBeGreaterThanOrEqual(15);
});

test("remove a player with a reason, then restore them from 'יצאו'", async ({ page }) => {
  const s = await openQueue(page);
  await row(s, P(7).name).click();
  await s.getByRole("button", { name: "הוצאה" }).click();
  const c = page.locator(".sheet", { hasText: `להוציא את ${P(7).name}?` });
  await c.getByLabel("סיבה").fill("לא הגיע לחימום");
  await c.getByRole("button", { name: "הוצאה" }).click();
  await toast(page, "הוסר");
  const r = await regOf(P(7).id);
  expect(r.status).toBe("cancelled");
  expect(r.cancellation_reason).toBe("לא הגיע לחימום");
  await page.waitForTimeout(1000);
  const q = page.locator(".sheet", { hasText: "הנרשמים" });
  if (!(await q.count())) return; // parent closed (see sheet back-stack finding)
  await view(q, "יצאו");
  await row(q, P(7).name).click();
  await q.getByRole("button", { name: "החזרה" }).click();
  await toast(page, "הוחזר לרשימה");
  expect(["attending", "payment_pending", "standby"]).toContain((await regOf(P(7).id)).status);
});
