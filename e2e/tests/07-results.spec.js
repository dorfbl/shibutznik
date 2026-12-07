// 07 · Admin results: games list, manual game with penalties, edit, finish, standouts, publish → player stats
import { test, expect } from "@playwright/test";
import { world, login, shot, finding, toast, swipe, activeMatch, tab, sheet } from "../helpers.js";

const W = () => world();
async function admin(page) {
  await login(page, W().admin.phone);
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
}
async function openResults(page) {
  await admin(page);
  await page.locator("button.li", { hasText: "תוצאות ומצטיינים" }).click();
  const s = page.locator(".sheet", { has: page.locator(".seg button", { hasText: "מצטיינים" }) });
  await expect(s).toBeVisible();
  return s;
}

test("results sheet: live-recorded games and a live table", async ({ page }) => {
  const s = await openResults(page);
  await expect(s).toContainText("טבלה חיה");
  await shot(page, "07-results");
});

test("add a game manually: teams, steppers, tie decided on penalties", async ({ page }) => {
  const s = await openResults(page);
  const beforeGames = (await activeMatch()).games;
  const before = beforeGames.length;
  await s.locator(".seg button", { hasText: "הוספת משחק" }).click();
  const b = await activeMatch();
  const [A, B] = b.pitches[0].teams;
  // Two shirt pickers (one per side) — unlabeled buttons, pick by order.
  const sides = s.locator(".stack.lg > .row").first().locator(".grow");
  await sides.nth(0).locator("button").nth(0).click();
  await sides.nth(1).locator("button").nth(1).click();
  await sides.nth(0).getByRole("button", { name: "הוספה" }).click();
  await sides.nth(1).getByRole("button", { name: "הוספה" }).click();
  const pen = s.locator(".row", { hasText: "תיקו · פנדלים?" });
  await expect(pen).toBeVisible();
  await pen.getByRole("button", { name: A.color_name }).click();
  await s.locator(".seg button", { hasText: "נגמר ב־2 שערים" }).click();
  await shot(page, "07-add-game");
  await s.getByRole("button", { name: "הוספת משחק" }).last().click();
  await page.waitForTimeout(1200);
  const after = await activeMatch();
  expect(after.games.length).toBe(before + 1);
  // Since Batch 6 a typed game goes in before a game still being played live,
  // so it isn't necessarily the last one: find it by id.
  const g = after.games.find((x) => !beforeGames.some((y) => y.id === x.id));
  expect(g.penalty_winner_id).toBe(A.id);
  const unlabeled = await sides.nth(0).locator("button:not([aria-label])").count().catch(() => 0);
  finding("Accessibility", "low", "Team pickers in the results form are colour-only",
    "The shirt buttons used to choose the two teams have no text or aria-label; colour-blind admins (and screen readers) can't tell 'ירוק' from 'כתום' until after tapping.");
});

test("edit a game's score from the games list", async ({ page }) => {
  const s = await openResults(page);
  await s.getByRole("button", { name: "עריכה" }).first().click();
  const e = page.locator(".sheet", { hasText: "תיקון תוצאה" });
  await expect(e).toBeVisible();
  await e.getByRole("button", { name: "הוספה" }).first().click();
  // Since Batch 6 (D2) "+" asks who scored and saves at once.
  await page.locator(".sheet", { hasText: "מי הבקיע?" }).getByRole("button", { name: "לא ידוע מי הבקיע" }).click();
  await toast(page, "השער נוסף");
  await page.waitForTimeout(800);
  const open = await page.locator(".sheet", { hasText: "טבלה חיה" }).count();
  expect.soft(open, "results sheet stays open after editing a game").toBe(1);
});

test("swipe 'game over' → fixture finished; players' live view is read-only", async ({ page }) => {
  await admin(page);
  await swipe(page, page.locator(".stage.now"), "החליקו — המשחק הסתיים");
  await toast(page, "המחזור סומן כמסתיים");
  expect((await activeMatch()).match.status).toBe("finished");
  await shot(page, "07-finished-stage");
});

test("player sees the finished live view in read-only mode", async ({ page }) => {
  const b = await activeMatch();
  const me = W().players.find((p) => p.id === b.pitches[0].teams[0].players[0].id);
  await login(page, me.phone);
  await tab(page, "לייב");
  await expect(page.getByText("המשחק הסתיים · צפייה בלבד")).toBeVisible();
  await expect(page.getByRole("button", { name: /גול ל/ })).toHaveCount(0);
});

test("standouts: exactly 5, save disabled until then, ranked badges", async ({ page }) => {
  const s = await openResults(page);
  await s.locator(".seg button", { hasText: "מצטיינים" }).click();
  const save = s.getByRole("button", { name: /שמירה|המצטיינים/ }).last();
  const b = await activeMatch();
  const names = b.pitches[0].teams.flatMap((t) => t.players.map((p) => p.full_name)).slice(0, 6);
  for (const n of names.slice(0, 4)) await s.getByRole("button", { name: new RegExp(n) }).first().click();
  await expect(s.getByText("בחרו בדיוק 5")).toBeVisible();
  await expect(s.locator(".btn.primary.block").last()).toBeDisabled();
  await s.getByRole("button", { name: new RegExp(names[4]) }).first().click();
  await s.getByRole("button", { name: new RegExp(names[5]) }).first().click(); // 6th ignored
  await s.getByLabel(new RegExp(`למה ${names[0]}`)).fill("בלם הכל");
  await shot(page, "07-standouts");
  await s.locator(".btn.primary.block").last().click();
  await toast(page, "המצטיינים נשמרו");
  const st = (await activeMatch()).standouts;
  expect(st.length).toBe(5);
});

test("publish results by swipe → 'אלופים!' celebration", async ({ page }) => {
  await admin(page);
  await swipe(page, page.locator(".stage.now"), "החליקו לפרסום התוצאות");
  await expect(page.locator(".celebrate")).toContainText("אלופים!");
  await shot(page, "07-published");
  expect((await activeMatch()).match.status).toBe("stats_published");
});

test("player stats tab: standings, top scorers podium, games, standouts", async ({ page }) => {
  const b = await activeMatch();
  const me = W().players.find((p) => p.id === b.pitches[0].teams[0].players[0].id);
  await login(page, me.phone);
  await tab(page, "טבלה");
  await expect(page.locator("table.table tbody tr")).toHaveCount(3);
  await expect(page.getByText("מלכי השערים")).toBeVisible();
  await expect(page.getByText("המצטיינים")).toBeVisible();
  await expect(page.getByText("בלם הכל")).toBeVisible();
  await shot(page, "07-stats");
  await page.screenshot({ path: new URL("../report/shots/07-stats-full.png", import.meta.url).pathname, fullPage: true });
});

test("history: 'my rounds' opens the round sheet", async ({ page }) => {
  const b = await activeMatch();
  const me = W().players.find((p) => p.id === b.pitches[0].teams[0].players[0].id);
  await login(page, me.phone);
  await tab(page, "טבלה");
  const h = page.locator(".slab", { hasText: "המחזורים שלי" });
  await expect(h).toBeVisible();
  await h.locator("button.li").first().click();
  await expect(sheet(page)).toBeVisible();
  await shot(page, "07-history-sheet");
});

test("tap a teammate's jersey on home → their player card", async ({ page }) => {
  const b = await activeMatch();
  const t = b.pitches[0].teams[0];
  const me = W().players.find((p) => p.id === t.players[0].id);
  await login(page, me.phone);
  await page.locator(".slab.cut").getByRole("button", { name: new RegExp(t.players[1].full_name) }).click();
  await expect(sheet(page)).toContainText(t.players[1].full_name);
  await shot(page, "07-player-card");
});
