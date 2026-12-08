// 05 · Team builder: autobalance, tap-to-swap, bench, colours, pitch name/senior, outsider, extra pitch, publish
import { test, expect } from "@playwright/test";
import { world, login, shot, finding, sheet, toast, swipe, activeMatch, tab } from "../helpers.js";

const W = () => world();

async function admin(page) {
  await login(page, W().admin.phone);
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
}
async function openTeams(page) {
  await admin(page);
  await page.locator("button.li", { hasText: "מגרשים וקבוצות" }).click();
  const s = page.locator(".sheet", { hasText: "בונה הקבוצות" });
  await expect(s).toBeVisible();
  return s;
}
const teamOf = (bundle, playerId) => bundle.pitches.flatMap((p) => p.teams).find((t) => t.players.some((x) => x.id === playerId));

test("autobalance by swipe builds balanced teams and opens the builder", async ({ page }) => {
  await admin(page);
  await swipe(page, page.locator(".stage.now"), "החליקו לבניית קבוצות אוטומטית");
  await toast(page, "הקבוצות נבנו");
  const s = page.locator(".sheet", { hasText: "בונה הקבוצות" });
  await expect(s).toBeVisible();
  await expect(s.locator(".team-card")).toHaveCount(3);
  for (const c of await s.locator(".team-card").all()) await expect(c).toContainText("5/5");
  await shot(page, "05-builder");
  const b = await activeMatch();
  expect(b.match.status).toBe("teams_draft");
  const avgs = b.pitches[0].teams.map((t) => t.players.reduce((a, p) => a + p.attack + p.defense + p.fitness, 0) / t.players.length);
  expect(Math.max(...avgs) - Math.min(...avgs)).toBeLessThan(6);
});

test("stage track moved to 'teams' with builder/queue buttons and the publish swipe", async ({ page }) => {
  await admin(page);
  const now = page.locator(".stage.now");
  await expect(now.getByRole("button", { name: "בונה הקבוצות" })).toBeVisible();
  await expect(now.getByRole("button", { name: "החליקו לפרסום ההרכבים" })).toBeVisible();
  await shot(page, "05-stage-teams");
});

test("tap a player, tap a player in another team → they swap", async ({ page }) => {
  const s = await openTeams(page);
  const b = await activeMatch();
  const [t1, t2] = b.pitches[0].teams;
  const a = t1.players[0], c = t2.players[0];
  await s.locator(".team-card").nth(0).getByRole("button", { name: new RegExp(a.full_name) }).click();
  await expect(s.getByText(`${a.full_name} נבחר`)).toBeVisible();
  await shot(page, "05-picked");
  await s.locator(".team-card").nth(1).getByRole("button", { name: new RegExp(c.full_name) }).click();
  await toast(page, "הוחלפו");
  const after = await activeMatch();
  expect(teamOf(after, a.id).id).toBe(t2.id);
  expect(teamOf(after, c.id).id).toBe(t1.id);
});

test("send a player to the bench and back into a team", async ({ page }) => {
  const s = await openTeams(page);
  const b = await activeMatch();
  const t3 = b.pitches[0].teams[2];
  const p = t3.players[0];
  await s.locator(".team-card").nth(2).getByRole("button", { name: new RegExp(p.full_name) }).click();
  // The bench header reads "ספסל · בלי קבוצה" since D5 (was "ממתינים לשיבוץ", easy to confuse with standby).
  // Tap the bench header itself (Batch 7: the corner point used before is now inside the "מבחוץ" button's 44 px touch area).
  await s.locator(".slab", { hasText: "ספסל · בלי קבוצה" }).locator("b", { hasText: "ספסל · בלי קבוצה" }).click();
  await page.waitForTimeout(900);
  await expect(s.locator(".team-card").nth(2)).toContainText("4/5");
  expect(teamOf(await activeMatch(), p.id)).toBeUndefined();
  await shot(page, "05-bench");
  // back in
  await s.locator(".slab", { hasText: "ספסל" }).getByRole("button", { name: new RegExp(p.full_name) }).click();
  await s.locator(".team-card").nth(2).click({ position: { x: 20, y: 60 } });
  await page.waitForTimeout(900);
  expect(teamOf(await activeMatch(), p.id)?.id).toBe(t3.id);
});

test("change a team's colour from the palette", async ({ page }) => {
  const s = await openTeams(page);
  await s.locator(".team-card").nth(0).locator("button.team-name").click();
  const pal = page.locator(".sheet", { hasText: "צבע קבוצה" });
  await expect(pal).toBeVisible();
  await shot(page, "05-palette");
  await pal.getByRole("button", { name: "סגול" }).click();
  await page.waitForTimeout(1000);
  const b = await activeMatch();
  expect(b.pitches[0].teams[0].color_name).toBe("סגול");
  const parentOpen = await page.locator(".sheet", { hasText: "בונה הקבוצות" }).count();
  expect.soft(parentOpen, "builder still open after picking a colour").toBe(1);
});

test("rename the pitch and mark it senior", async ({ page }) => {
  const s = await openTeams(page);
  const name = s.getByLabel("שם המגרש");
  await name.fill("מגרש הכוכבים");
  await name.blur();
  await page.waitForTimeout(1500);
  const senior = s.locator(".btn.ghost.xs", { hasText: /רגיל|בכיר/ });
  const wasSenior = /בכיר/.test(await senior.innerText());
  await senior.click();
  await expect(senior).toContainText(wasSenior ? "רגיל" : "בכיר");
  await senior.click(); // and back
  await expect(senior).toContainText(wasSenior ? "בכיר" : "רגיל");
  const p = (await activeMatch()).pitches[0];
  expect(p.label).toBe("מגרש הכוכבים");
  expect(typeof p.is_senior).toBe("boolean");
});

test("bring an outsider onto the bench", async ({ page }) => {
  const s = await openTeams(page);
  await s.getByRole("button", { name: "מבחוץ" }).click();
  const o = page.locator(".sheet", { hasText: "מי נכנס לספסל?" });
  await expect(o).toBeVisible();
  await o.locator("button.li").first().click();
  await toast(page, "נוסף לספסל");
});

test("open an extra pitch and close it again (swipe confirm)", async ({ page }) => {
  const s = await openTeams(page);
  await s.getByRole("button", { name: "מגרש נוסף" }).click();
  await toast(page, "נפתח מגרש");
  await expect(s.locator(".seg").first()).toContainText("מגרש 2");
  await s.locator(".seg button", { hasText: "מגרש 2" }).click();
  await shot(page, "05-second-pitch");
  await s.locator(".btn.danger", { hasText: "סגירה" }).click();
  const c = page.locator(".sheet", { hasText: "לסגור את" });
  await swipe(page, c);
  await page.waitForTimeout(1000);
  expect((await activeMatch()).pitches.length).toBe(1);
});

test("re-balance everything from the builder header", async ({ page }) => {
  const s = await openTeams(page);
  await s.getByRole("button", { name: "איזון" }).click();
  const c = page.locator(".sheet", { hasText: "לבנות מחדש את כל הקבוצות?" });
  await swipe(page, c);
  await toast(page, "אוזן מחדש");
  const b = await activeMatch();
  expect(b.pitches[0].teams.every((t) => t.players.length === 5)).toBe(true);
});

test("publish lineups by swipe → celebration + push offer", async ({ page }) => {
  await admin(page);
  await swipe(page, page.locator(".stage.now"), "החליקו לפרסום ההרכבים");
  await expect(page.locator(".celebrate")).toContainText("פורסם!");
  const offer = page.locator(".sheet", { hasText: "לשלוח פוש?" });
  await expect(offer).toBeVisible();
  await shot(page, "05-published-offer");
  await offer.getByRole("button", { name: "לא עכשיו" }).click();
  expect((await activeMatch()).match.status).toBe("teams_published");
});

test("player sees their team on home and all lineups in the squad tab", async ({ page }) => {
  const b = await activeMatch();
  const t = b.pitches[0].teams[0];
  const me = W().players.find((p) => p.id === t.players[0].id);
  await login(page, me.phone);
  await expect(page.getByText("היום אתה משחק ב")).toBeVisible();
  await expect(page.locator(".slab.cut")).toContainText(t.color_name);
  await shot(page, "05-my-team");
  await tab(page, "הרכב");
  await expect(page.locator(".screen")).toContainText("ההרכבים");
  await shot(page, "05-lineups");
});
