// 06 · Live scoring on the pitch: start game, goals/assists, own goal, tie → penalties, delete goal, next game, clock
import { test, expect } from "@playwright/test";
import { world, login, shot, finding, toast, activeMatch, tab, adminApi } from "../helpers.js";

const W = () => world();
let ctx; // { pitch, A, B, C, me }
async function setup() {
  const b = await activeMatch();
  const pitch = b.pitches[0];
  const [A, B, C] = pitch.teams;
  const me = W().players.find((p) => p.id === A.players[0].id);
  ctx = { b, pitch, A, B, C, me };
  return ctx;
}
async function games() {
  const a = await adminApi();
  return a("GET", `/api/pitches/${ctx.pitch.id}/games`);
}
async function openLive(page) {
  if (!ctx) await setup();
  await login(page, ctx.me.phone);
  await tab(page, "לייב");
}
const goalSheet = (page) => page.locator(".sheet", { hasText: /מי הבקיע\?|מי בישל\?/ });

test("live tab before any game: clock + 'first game' call to action", async ({ page }) => {
  await openLive(page);
  // The compact clock (Batch 6, A1-03) has no title row; it is named for assistive tech.
  await expect(page.getByRole("timer", { name: "שעון משחק" })).toBeVisible();
  await expect(page.getByText("עוד לא התחיל אף משחק")).toBeVisible();
  await shot(page, "06-live-empty");
});

test("start game 1: pick two shirts → kick-off", async ({ page }) => {
  await openLive(page);
  await page.getByRole("button", { name: "משחק ראשון" }).click();
  const s = page.locator(".sheet", { hasText: "מי עולה לשחק?" });
  const kick = s.getByRole("button", { name: "שריקת פתיחה" });
  await expect(kick).toBeDisabled();
  await s.getByRole("button", { name: ctx.A.color_name }).click();
  await s.getByRole("button", { name: ctx.B.color_name }).click();
  await shot(page, "06-new-game");
  await kick.click();
  await toast(page, "יאללה, שורקים!");
  await expect(page.locator(".scoreboard")).toBeVisible();
  await expect(page.getByText(/משחק 1 ·/)).toBeVisible();
  await shot(page, "06-scoreboard");
});

test("goal with assist: team → scorer → assister → GOAL! celebration", async ({ page }) => {
  await openLive(page);
  await page.getByRole("button", { name: `גול ל${ctx.A.color_name}` }).click();
  const s = goalSheet(page);
  await expect(s).toContainText("מי הבקיע?");
  await shot(page, "06-goal-scorer");
  await s.getByRole("button", { name: ctx.A.players[1].full_name }).click();
  await expect(s).toContainText("מי בישל?");
  await expect(s.getByRole("button", { name: ctx.A.players[1].full_name })).toHaveCount(0); // can't assist yourself
  await s.getByRole("button", { name: ctx.A.players[2].full_name }).click();
  await expect(page.locator(".celebrate")).toContainText("גוֹל!");
  await shot(page, "06-goal-celebrate");
  const g = await games();
  const goal = g.goals.at(-1);
  expect(goal.scorer_id ?? goal.scorer_player_id ?? goal.scorer_name).toBeTruthy();
  expect(g.games.at(-1).team_a_goals + g.games.at(-1).team_b_goals).toBe(1);
});

test("goal without assist", async ({ page }) => {
  await openLive(page);
  await page.getByRole("button", { name: `גול ל${ctx.B.color_name}` }).click();
  const s = goalSheet(page);
  await s.getByRole("button", { name: ctx.B.players[0].full_name }).click();
  await s.getByRole("button", { name: "בלי בישול" }).click();
  await expect(page.locator(".celebrate")).toBeVisible();
  const g = (await games()).games.at(-1);
  expect([g.team_a_goals, g.team_b_goals].sort()).toEqual([1, 1]);
});

test("own goal credited to the other side", async ({ page }) => {
  await openLive(page);
  await page.getByRole("button", { name: `גול ל${ctx.A.color_name}` }).click();
  const s = goalSheet(page);
  await s.getByRole("button", { name: new RegExp(`שער עצמי של ${ctx.B.color_name}`) }).click();
  await expect(page.locator(".celebrate")).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(page.locator(".list").first()).toContainText(`שער עצמי · לטובת ${ctx.A.color_name}`);
});

test("level score shows the penalties picker; choosing a winner is saved", async ({ page }) => {
  await openLive(page);
  // 2-1 → make it 2-2
  await page.getByRole("button", { name: `גול ל${ctx.B.color_name}` }).click();
  const s = goalSheet(page);
  await s.getByRole("button", { name: ctx.B.players[1].full_name }).click();
  await s.getByRole("button", { name: "בלי בישול" }).click();
  await page.waitForTimeout(2600);
  const pen = page.locator(".slab.flat", { hasText: "תיקו · הוכרע בפנדלים?" });
  await expect(pen).toBeVisible();
  await pen.getByRole("button", { name: ctx.B.color_name }).click();
  await toast(page, "המנצחת בפנדלים נקבעה");
  await shot(page, "06-penalties");
  expect((await games()).games.at(-1).penalty_winner_id).toBe(ctx.B.id);
});

test("deleting a goal recomputes the score and clears the shoot-out", async ({ page }) => {
  await openLive(page);
  const before = (await games()).goals.length;
  await page.getByRole("button", { name: "מחיקת שער" }).first().click();
  await page.waitForTimeout(1200);
  const g = await games();
  expect(g.goals.length).toBe(before - 1);
  expect(g.games.at(-1).penalty_winner_id).toBeNull();
  // Since Batch 6 (A1-16) the removal can be undone; the finding is raised only if it can't.
  const undo = await page.locator("#undo-bar").getByRole("button", { name: "ביטול" }).isVisible().catch(() => false);
  if (!undo) finding("Live", "medium", "Deleting a goal has no confirmation or undo",
    "The small trash icon next to each goal deletes immediately. On a phone at the pitch side an accidental tap silently changes the score (and clears a penalty winner).");
});

test("start game 2 — previous game listed with its result", async ({ page }) => {
  await openLive(page);
  await page.getByRole("button", { name: "משחק חדש" }).click();
  const s = page.locator(".sheet", { hasText: "מי עולה לשחק?" });
  await s.getByRole("button", { name: ctx.C.color_name }).click();
  await s.getByRole("button", { name: ctx.A.color_name }).click();
  await s.getByRole("button", { name: "שריקת פתיחה" }).click();
  await toast(page, "יאללה, שורקים!");
  await expect(page.getByText("משחקים קודמים")).toBeVisible();
  await expect(page.getByText(/משחק 2 ·/)).toBeVisible();
  await page.getByRole("button", { name: `גול ל${ctx.C.color_name}` }).click();
  const g = goalSheet(page);
  await g.getByRole("button", { name: ctx.C.players[0].full_name }).click();
  await g.getByRole("button", { name: ctx.C.players[1].full_name }).click();
  await page.waitForTimeout(2500);
  await shot(page, "06-game2");
});

test("deleting a game asks for confirmation (in-app since Batch 6, A1-17); declining keeps it", async ({ page }) => {
  await openLive(page);
  let dialog = null;
  page.once("dialog", async (d) => { dialog = d.message(); await d.dismiss(); });
  await page.getByRole("button", { name: "מחיקת משחק" }).click();
  const inApp = page.locator(".sheet", { hasText: /למחוק את משחק/ });
  const asked = await inApp.waitFor({ state: "visible", timeout: 2000 }).then(() => true).catch(() => false);
  if (asked) await inApp.getByRole("button", { name: "השארה" }).click();
  await page.waitForTimeout(500);
  expect(asked || Boolean(dialog), "deleting a game must ask first").toBe(true);
  expect((await games()).games.length).toBe(2);
  if (dialog) finding("Live", "low", "'Delete game' uses the native browser confirm()",
    "Everywhere else confirmations are in-app bottom sheets with swipe; here a grey system dialog (with the site URL) pops up. Inconsistent and looks broken inside an installed PWA.");
});

test("match clock: set minutes, start, pause, resume, reset — persists across reload", async ({ page }) => {
  await openLive(page);
  const clock = page.locator(".slab.timer");
  await clock.locator(".stepper button").last().click(); // 7 → 8
  await expect(clock).toContainText("8′");
  await clock.getByRole("button", { name: /התחלה/ }).click();
  await page.waitForTimeout(2200);
  await expect(clock.getByRole("button", { name: /עצירה/ })).toBeVisible();
  await page.reload();
  await expect(page.locator("nav.dock")).toBeVisible();
  await tab(page, "לייב");
  await expect(page.locator(".slab.timer").getByRole("button", { name: /עצירה/ })).toBeVisible(); // still running after reload
  await page.locator(".slab.timer").getByRole("button", { name: /עצירה/ }).click();
  await expect(page.locator(".slab.timer").getByRole("button", { name: /המשך/ })).toBeVisible();
  await page.locator(".slab.timer").getByRole("button", { name: "איפוס" }).click();
  await expect(page.locator(".slab.timer").getByRole("button", { name: /התחלה/ })).toBeVisible();
  const unlabeled = await page.locator(".slab.timer .stepper button:not([aria-label])").count();
  if (unlabeled) finding("Accessibility", "low", "Match-clock −/+ buttons have no accessible name", "Screen readers announce them as '−' / '+' with no context (the Stepper component elsewhere has 'הפחתה'/'הוספה').");
});

test("a player who isn't on a team can't record (read-only message)", async ({ page }) => {
  const b = await activeMatch();
  const assigned = new Set(b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id))));
  const out = W().players.find((p) => !assigned.has(p.id));
  await login(page, out.phone);
  await tab(page, "לייב");
  await expect(page.getByText("אתה לא משובץ במחזור הזה")).toBeVisible();
  await shot(page, "06-not-on-pitch");
});
