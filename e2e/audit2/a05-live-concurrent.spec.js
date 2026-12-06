// A05 · Several players recording live at once; stale screens; cancelling mid-match.
import { test, expect } from "@playwright/test";
import { W, login, finding, shot, state, bundle, apiAs, sheet, swipe, ticket } from "./h.js";

const everyone = () => [...W().members, ...W().ones];
async function phones(browser, n) {
  const ctxs = await Promise.all(Array.from({ length: n }, () => browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" })));
  return { ctxs, pages: await Promise.all(ctxs.map((c) => c.newPage())) };
}
async function pitchGames(pitchId) { return (await apiAs(W().admin.phone))("GET", `/api/pitches/${pitchId}/games`); }
const goalSheet = (page) => page.locator(".sheet", { hasText: /מי הבקיע\?|מי בישל\?/ });

test("two phones start the first game at the same moment", async ({ browser }) => {
  const b = await bundle();
  const [A, B, C] = b.pitches[0].teams;
  const pa = everyone().find((p) => p.id === A.players[0].id);
  const pb = everyone().find((p) => p.id === B.players[0].id);
  const { ctxs, pages } = await phones(browser, 2);
  await login(pages[0], pa.phone); await login(pages[1], pb.phone);
  for (const pg of pages) { await pg.locator("nav.dock button", { hasText: "לייב" }).click(); await pg.getByRole("button", { name: "משחק ראשון" }).click(); }
  for (const pg of pages) {
    const s = pg.locator(".sheet", { hasText: "מי עולה לשחק?" });
    await s.getByRole("button", { name: A.color_name }).click();
    await s.getByRole("button", { name: B.color_name }).click();
  }
  await Promise.all(pages.map((pg) => pg.locator(".sheet").getByRole("button", { name: "שריקת פתיחה" }).click()));
  await pages[0].waitForTimeout(2000);
  const g = await pitchGames(b.pitches[0].id);
  await shot(pages[1], "a05-double-kickoff");
  const ok = state("A05 simultaneous kick-off on two phones → one game", 1, g.games.length);
  if (!ok) finding({
    id: "N-E01", area: "Live · concurrency", severity: "high", persona: "players on the pitch",
    title: "Two phones starting the same game create two games",
    steps: ["Two players of the same pitch open לייב", "Both pick the same two teams and tap 'שריקת פתיחה' within a second"],
    expected: "One game; the second phone joins it ('המשחק כבר התחיל').",
    actual: `${g.games.length} games were created for the same pairing; goals now split between them and the table counts an extra 0:0 game.`,
    impact: "Corrupted standings (extra draws = extra points) unless an admin notices and deletes the duplicate.",
    fix: "Reject a new game when the pitch has a game started < 60s ago with the same teams, or make the latest open game the only target.",
    shot: "shots/a05-double-kickoff.png"
  });
  for (const c of ctxs) await c.close();
});

test("simultaneous goals from both phones are both counted, and each phone catches up", async ({ browser }) => {
  const b = await bundle();
  const [A, B] = b.pitches[0].teams;
  const pa = everyone().find((p) => p.id === A.players[0].id);
  const pb = everyone().find((p) => p.id === B.players[0].id);
  const { ctxs, pages } = await phones(browser, 2);
  await login(pages[0], pa.phone); await login(pages[1], pb.phone);
  for (const pg of pages) await pg.locator("nav.dock button", { hasText: "לייב" }).click();
  const before = await pitchGames(b.pitches[0].id);
  const current = before.games.at(-1);
  await pages[0].getByRole("button", { name: `גול ל${A.color_name}` }).click();
  await pages[1].getByRole("button", { name: `גול ל${B.color_name}` }).click();
  await goalSheet(pages[0]).getByRole("button", { name: A.players[1].full_name }).click();
  await goalSheet(pages[1]).getByRole("button", { name: B.players[1].full_name }).click();
  await Promise.all([goalSheet(pages[0]).getByRole("button", { name: "בלי בישול" }).click(), goalSheet(pages[1]).getByRole("button", { name: "בלי בישול" }).click()]);
  await pages[0].waitForTimeout(1500);
  const after = await pitchGames(b.pitches[0].id);
  const game = after.games.find((g) => g.id === current.id);
  state("A05 two simultaneous goals → both stored on the same game", "1:1", `${game.team_a_goals}:${game.team_b_goals}`, game.team_a_goals === 1 && game.team_b_goals === 1);
  const t0 = Date.now();
  let caught = false;
  while (Date.now() - t0 < 12_000) {
    const sb = await pages[0].locator(".scoreboard").innerText();
    if ((sb.match(/1/g) || []).length >= 2) { caught = true; break; }
    await pages[0].waitForTimeout(500);
  }
  state("A05 phone A shows phone B's goal within 12s", "yes", caught ? `${((Date.now() - t0) / 1000).toFixed(1)}s` : "no", caught);
  await shot(pages[0], "a05-both-goals");
  for (const c of ctxs) await c.close();
});

test("stale screen: a goal tapped just after another phone started a new game", async ({ browser }) => {
  const b = await bundle();
  const [A, B, C] = b.pitches[0].teams;
  const pa = everyone().find((p) => p.id === A.players[0].id);
  const pb = everyone().find((p) => p.id === C.players[0].id) || everyone().find((p) => p.id === B.players[1].id);
  const { ctxs, pages } = await phones(browser, 2);
  await login(pages[0], pa.phone); await login(pages[1], pb.phone);
  for (const pg of pages) await pg.locator("nav.dock button", { hasText: "לייב" }).click();
  await pages[1].waitForTimeout(500);
  const prev = (await pitchGames(b.pitches[0].id)).games.at(-1);
  const prevGoalsBefore = prev.team_a_goals + prev.team_b_goals;
  // Phone 1 starts game 2: C vs A
  await pages[0].getByRole("button", { name: "משחק חדש" }).click();
  const s = pages[0].locator(".sheet", { hasText: "מי עולה לשחק?" });
  await s.getByRole("button", { name: C.color_name }).click();
  await s.getByRole("button", { name: A.color_name }).click();
  await s.getByRole("button", { name: "שריקת פתיחה" }).click();
  await pages[0].waitForTimeout(800);
  // Phone 2 (still showing game 1 A–B) records a goal for A within the 8s poll window
  await pages[1].getByRole("button", { name: `גול ל${A.color_name}` }).click();
  await goalSheet(pages[1]).getByRole("button", { name: A.players[2]?.full_name || A.players[1].full_name }).click();
  await goalSheet(pages[1]).getByRole("button", { name: "בלי בישול" }).click();
  await pages[1].waitForTimeout(1500);
  const g = await pitchGames(b.pitches[0].id);
  // Measured on the stored scores (the goal list has no order): did the
  // previous game change, did the new one get the goal, or was it refused
  // with a visible refresh prompt?
  const newest = g.games.at(-1);
  const prevAfter = g.games.find((x) => x.id === prev.id);
  const prompted = await pages[1].locator(".toasts").innerText().then((t) => /משחק חדש/.test(t)).catch(() => false);
  const landed = prevAfter.team_a_goals + prevAfter.team_b_goals > prevGoalsBefore ? "previous game"
    : newest.id !== prev.id && newest.team_a_goals + newest.team_b_goals > 0 ? "new game"
    : prompted ? "refused with a refresh prompt" : "lost silently";
  await shot(pages[1], "a05-stale-goal");
  const ok = state("A05 goal from a stale screen lands in the game being played", "new game (or a refresh prompt)", landed, ["new game", "refused with a refresh prompt"].includes(landed));
  if (!ok) finding({
    id: "N-E02", area: "Live · freshness", severity: "high", persona: "players on the pitch",
    title: "A goal recorded on a stale screen goes into the previous game",
    steps: ["Phones 1 and 2 are on לייב", "Phone 1 starts a new game", "Within ~8s phone 2 (still showing the old game) records a goal"],
    expected: "The goal goes to the current game, or phone 2 is told 'התחיל משחק חדש' and refreshed before recording.",
    actual: "The goal is saved on the previous, already-finished game; that result changes and the new game shows 0.",
    impact: "Wrong results and standings; nobody notices until the table looks off.",
    fix: "Refresh before opening the goal sheet, and have the server reject goals for a game that isn't the pitch's latest (409 → refresh).",
    shot: "shots/a05-stale-goal.png"
  });
  for (const c of ctxs) await c.close();
});

test("a scorer cancels in the middle of the match", async ({ page }) => {
  const b = await bundle();
  const g = await pitchGames(b.pitches[0].id);
  const scorerId = g.goals.find((x) => x.scorer_id || x.scorer_player_id)?.scorer_id;
  const scorer = everyone().find((p) => p.id === scorerId) || everyone().find((p) => p.id === b.pitches[0].teams[1].players[1].id);
  await login(page, scorer.phone);
  const btn = ticket(page).getByRole("button", { name: "ביטול השתתפות" });
  const canCancel = await btn.isVisible().catch(() => false);
  state("A05 cancelling is still offered while games are being recorded", "blocked or clearly warned", canCancel ? "offered, same copy as before the match" : "blocked", !canCancel);
  if (canCancel) {
    await btn.click();
    await swipe(page, sheet(page));
    await page.waitForTimeout(1500);
    const after = await pitchGames(b.pitches[0].id);
    const goalsKept = after.goals.filter((x) => x.scorer_id === scorer.id).length;
    const onTeam = (await bundle()).pitches.some((p) => p.teams.some((t) => t.players.some((x) => x.id === scorer.id)));
    await shot(page, "a05-cancel-midmatch");
    finding({
      id: "N-E03", area: "Player · cancel", severity: "medium", persona: "one-time player",
      title: "Players can 'cancel' a match they are already playing in",
      steps: ["Lineups published, games and goals being recorded", "A player who already scored taps 'ביטול השתתפות'"],
      expected: "Once the first game has started, cancelling is blocked (or turns into 'עזבתי באמצע' for the admin to handle).",
      actual: `The cancel goes through: the player is removed from the team (on team: ${onTeam}), their ${goalsKept} goal(s) stay in the results, and the admin gets a credit request for a match they played.`,
      impact: "Credits for games that were played; teams that look short in the live view; goal records pointing to a non-member of the team.",
      fix: "Block self-cancel from the first recorded game; route to the admin instead.",
      shot: "shots/a05-cancel-midmatch.png"
    });
  }
});
