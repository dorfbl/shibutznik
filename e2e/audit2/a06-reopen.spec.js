// A06 · Finish → publish → reopen → correct → republish; then the next round.
import { test, expect } from "@playwright/test";
import { W, login, flow, finding, shot, state, adminState, bundle, apiAs, swipe, adminHome, sheet, toast, coverage, patchMatch, registrationSwitches } from "./h.js";

const everyone = () => [...W().members, ...W().ones];
const stats = async (id) => (await apiAs(W().admin.phone))("GET", `/api/players/${id}/stats`);

test("finish, pick standouts and publish the round", async ({ page }) => {
  const b = await bundle();
  const playing = b.pitches.flatMap((p) => p.teams.flatMap((t) => t.players));
  await (await apiAs(W().admin.phone))("POST", `/api/admin/matches/${b.match.id}/standouts`, { standouts: playing.slice(0, 5).map((p) => ({ playerId: p.id, reason: "" })) });
  await adminHome(page);
  const f = flow(page, "Admin · close the round (finish → publish)", "experienced admin");
  await f.swipe(page.locator(".stage.now"), "החליקו — המשחק הסתיים");
  await page.waitForTimeout(1000);
  await f.swipe(page.locator(".stage.now"), "החליקו לפרסום התוצאות");
  await page.waitForTimeout(1500);
  f.done();
  state("A06 round published", "stats_published", (await bundle()).match.status);
});

test("reopen a published round and correct a score", async ({ page }) => {
  const b = await bundle();
  const g0 = b.games[0];
  const a = await apiAs(W().admin.phone);
  const scorer = (b.goals || []).find((x) => x.game_id === g0.id && x.scorer_id);
  const before = scorer ? await stats(scorer.scorer_id) : null;
  await adminHome(page);
  const f = flow(page, "Admin · reopen a published round and fix a score", "experienced admin");
  // Option 1: 'תיקון תוצאות' without reopening
  const fixBtn = page.getByRole("button", { name: "תיקון תוצאות" });
  const direct = await fixBtn.isVisible().catch(() => false);
  // Option 2: 'חזרה לשלב הזה' on the finished stage
  const back = page.locator(".stage.done", { hasText: "הסתיים" }).getByRole("button", { name: "חזרה לשלב הזה" });
  const canReopen = await back.count();
  let asked = false;
  if (canReopen) {
    await f.tap(back);
    asked = await page.locator(".sheet", { hasText: /לפתוח|לחזור|בטוח/ }).waitFor({ state: "visible", timeout: 1500 }).then(() => true).catch(() => false);
    // Since Batch 6 the reopen is a swipe-confirm that explains the effect: complete it.
    if (asked) await f.swipe(page.locator(".sheet", { hasText: /לפתוח|לחזור|בטוח/ }), "החליקו להסתרת התוצאות");
    await page.waitForTimeout(1000);
  }
  state("A06 reopened status", "finished", (await bundle()).match.status, true);
  if (!asked) finding({
    id: "N-F01", area: "Admin · reopen", severity: "medium", persona: "experienced admin",
    title: "Un-publishing a finished round is one unconfirmed tap",
    steps: ["Round is published (players see the table)", "Admin taps the small 'חזרה לשלב הזה' under an earlier stage"],
    expected: "A confirm that explains the effect ('התוצאות יוסתרו מהשחקנים עד שתפרסמו שוב') — this is the one place a confirm is warranted.",
    actual: "The round goes back immediately; players' standings, podium and standouts disappear from their Table tab. Meanwhile forward moves (finish, publish) require a full swipe. The safety is inverted.",
    impact: "An accidental tap hides results from the whole club; going back to 'teams' even reopens live editing for every player.",
    fix: "Use the swipe-confirm for backward moves (with the consequence spelled out) and keep a 'תיקון תוצאות' path that doesn't unpublish."
  });
  // Correct the first game's score
  await f.tap(page.locator(".stage.now").getByRole("button", { name: /תוצאות/ }).first(), { sheet: true });
  const rs = page.locator(".sheet", { has: page.locator(".seg button", { hasText: "מצטיינים" }) });
  await f.tap(rs.getByRole("button", { name: "עריכה" }).first(), { sheet: true });
  const e = page.locator(".sheet", { hasText: "תיקון תוצאה" });
  await f.tap(e.getByRole("button", { name: "הוספה" }).first());
  // Since Batch 6 (D2) "+" asks who scored; the audit picks "unknown" (no player credited).
  const who = page.locator(".sheet", { hasText: "מי הבקיע?" });
  if (await who.isVisible({ timeout: 2000 }).catch(() => false)) await f.tap(who.getByRole("button", { name: "לא ידוע מי הבקיע" }));
  const save = e.getByRole("button", { name: /^(שמירה|סגירה)$/ });
  if (await save.isVisible().catch(() => false)) await f.tap(save);
  await page.waitForTimeout(1200);
  const g1 = (await bundle()).games.find((x) => x.id === g0.id);
  state("A06 corrected score saved", `${g0.team_a_goals + 1}:${g0.team_b_goals}`, `${g1.team_a_goals}:${g1.team_b_goals}`);
  // Did the score change create/attach a goal, or now score ≠ sum of goal events?
  const goals = ((await bundle()).goals || []).filter((x) => x.game_id === g0.id);
  const sumA = goals.filter((x) => x.team_id === g1.team_a_id).length;
  const consistent = sumA === g1.team_a_goals;
  state("A06 after a manual score fix, the goal list still adds up to the score", `${g1.team_a_goals} goals for side A`, `${sumA} goal events`, consistent);
  if (!consistent) finding({
    id: "N-F02", area: "Results · integrity", severity: "medium", persona: "experienced admin",
    title: "Editing a score by hand leaves goals and score out of sync",
    steps: ["Round has live-recorded goals", "Admin opens 'תיקון תוצאה' and bumps a team's score with +", "Save"],
    expected: "Asked who scored the extra goal (or told the top-scorers list won't change).",
    actual: `Score shows ${g1.team_a_goals} but only ${sumA} goal events exist for that side; the scorers table and player cards don't match the table.`,
    impact: "Top-scorer race and player cards disagree with the standings; disputes in the group.",
    fix: "When the score is raised, open the 'מי הבקיע' picker; when lowered, ask which goal to remove."
  });
  // Republish
  if ((await bundle()).match.status !== "stats_published") {
    await adminHome(page);
    await f.swipe(page.locator(".stage.now"), "החליקו לפרסום התוצאות");
    await page.waitForTimeout(1500);
  }
  f.done({ directFixAvailable: direct });
  state("A06 republished", "stats_published", (await bundle()).match.status);
});

test("next round: create from the strip; players see the new one, old results stay reachable", async ({ page, browser }) => {
  await adminHome(page);
  const f = flow(page, "Admin · open the next round (from a closed one)", "experienced admin");
  await f.tap(page.locator(".hscroll .kpi", { hasText: "מחזור חדש" }), { sheet: true });
  await f.type(sheet(page).getByLabel("שם המחזור"), "מחזור 2");
  await f.type(sheet(page).getByLabel("תאריך"), "2026-12-15");
  await f.tap(sheet(page).getByRole("button", { name: "פתיחת המחזור" }));
  await page.waitForTimeout(1200);
  await registrationSwitches(page);
  const prefilled = await page.getByRole("switch").filter({ hasText: "הרשמה למנויים" }).getAttribute("aria-checked");
  f.done({ copiesPreviousSettings: prefilled === "true" });
  const a = await apiAs(W().admin.phone);
  const r2 = (await adminState()).activeMatch.match;
  await patchMatch(r2.id, { members_can_register: true, one_timers_can_register: true, roster_published: true });
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const pp = await ctx.newPage();
  const me = W().members[1];
  await login(pp, me.phone);
  const day = await pp.locator("#home-fixture .flip").first().getAttribute("aria-label");
  state("A06 player's home moves to the new round", "15", day);
  await pp.locator("nav.dock button", { hasText: "טבלה" }).click();
  await pp.waitForTimeout(800);
  const tableVisible = await pp.locator("table.table").isVisible().catch(() => false);
  const historyVisible = await pp.getByText("המחזורים שלי").isVisible().catch(() => false);
  await shot(pp, "a06-table-after-new-round", true);
  state("A06 last round's table still visible after a new round opens", "table or history", tableVisible ? "table" : historyVisible ? "history only" : "nothing", tableVisible || historyVisible);
  if (!tableVisible) finding({
    id: "N-F03", area: "Player · table", severity: "medium", persona: "monthly member",
    title: "The moment the next round opens, last week's table disappears",
    steps: ["Round 1 is published", "Admin opens round 2 (registration)", "Player opens the טבלה tab"],
    expected: "Last published table stays the default view until the next one is published.",
    actual: `The table tab shows 'התוצאות עוד לא פורסמו' (about round 2)${historyVisible ? "; round 1 is only reachable via 'המחזורים שלי'" : ""}. Players who missed a game don't see it at all.`,
    impact: "The most-viewed screen goes empty for a week, right after the most interesting moment.",
    fix: "Show the latest published round on the Table tab; label it with its date.",
    shot: "shots/a06-table-after-new-round.png"
  });
  await ctx.close();
});
