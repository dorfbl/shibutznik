// U05 · Admin UX measurement (Batch 5). Builds one realistic round through the
// API and, at each stage, captures the admin's round screen on a 360×780 phone:
// full-page screenshot, page height, and where (if at all) each outstanding
// issue is visible without opening anything. Run before and after Batch 5
// (UX_LABEL=before|after) to compare. Writes e2e/audit2-report/ux/<label>/.
import { test } from "@playwright/test";
import fs from "node:fs";
import { W, apiAs, adminApi, bundle, patchMatch, login } from "./h.js";
import { q, made, cleanup, round, oneTimers, register, cancel, reg } from "./rh.js";

const LABEL = process.env.UX_LABEL || "after";
const OUT = new URL(`../audit2-report/ux/${LABEL}/`, import.meta.url);
test.afterAll(cleanup);

// The issues an admin has to notice, and the words that show each one.
const ISSUES = {
  "payment to approve": /ממתין לאישור תשלום|לא שילמו|תשלום ·|תשלומים פתוחים|לאישור תשלום/,
  "cancellation to review": /ביטול ·|ביטולים|לטיפול בביטול|ממתינים לאישור ביטול/,
  "short team": /קבוצות חסרות|חסר שחקן|חסרים/,
  "bench (no team)": /על הספסל|בלי קבוצה/,
  "reconfirmation pending": /לא אישרו|ממתינים \d|אישורי הגעה/,
  "registration open/closed": /ההרשמה (פתוחה|סגורה)/
};

async function measure(page, stage) {
  fs.mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(900);
  await page.screenshot({ path: new URL(`${stage}.png`, OUT).pathname, fullPage: true });
  await page.screenshot({ path: new URL(`${stage}-fold.png`, OUT).pathname });
  const m = await page.evaluate((issues) => {
    const fold = innerHeight;
    const out = { height: document.documentElement.scrollHeight, fold, issues: {} };
    const els = [...document.querySelectorAll(".screen *")].filter((e) => e.children.length === 0 || e.matches("b,small,span,button,.chip"));
    for (const [name, src] of Object.entries(issues)) {
      const re = new RegExp(src);
      const hit = els.find((e) => re.test(e.textContent || "") && e.getBoundingClientRect().height > 0);
      out.issues[name] = hit ? Math.round(hit.getBoundingClientRect().top + scrollY) : null;
    }
    // The stage's main action: the first swipe or primary button inside the stage card.
    const primary = document.querySelector(".stages .stage.now .swipe, .stages .stage.now .btn.primary");
    out.primary = primary ? Math.round(primary.getBoundingClientRect().top + scrollY) : null;
    return out;
  }, Object.fromEntries(Object.entries(ISSUES).map(([k, v]) => [k, v.source])));
  const file = new URL("metrics.json", OUT);
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  all[stage] = m;
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
}

async function adminRound(page) {
  await login(page, W().admin.phone);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
}

test("admin round screen through a whole round (360×780)", async ({ page }) => {
  test.setTimeout(180_000);
  const m = await round("U05", "2028-11-05", { teams: 2, size: 2, price: 30 });
  const ps = await oneTimers(W().ones.slice(0, 7), 0);
  for (const p of ps.slice(0, 6)) await register(m, p);
  await (await adminApi())("PATCH", `/api/admin/registrations/${(await reg(m.id, ps[0])).id}`, { payment_confirmed: true });
  await cancel(m, ps[1], "עבודה");
  await adminRound(page);
  await measure(page, "1-registration");

  await (await adminApi())("POST", `/api/admin/matches/${m.id}/autobalance`);
  await patchMatch(m.id, { approved_pitch_count: 2 });
  await (await adminApi())("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: ps[6].id, status: "attending" });
  await page.reload();
  await measure(page, "2-teams-draft");

  await patchMatch(m.id, { status: "teams_published" });
  const b = await bundle(m.id);
  const seatedOnTeam = b.pitches[0].teams[0].players[0];
  await cancel(m, ps.find((p) => p.id === seatedOnTeam.id), "חולה");
  const cur = await bundle(m.id);
  await (await adminApi())("POST", `/api/admin/matches/${m.id}/postpone`, {
    match_date: "2028-11-12", starts_at: "20:00", location: cur.match.location, reconfirm: true, deadline: new Date(Date.now() + 864e5).toISOString(),
    expect: { match_date: cur.match.match_date, starts_at: String(cur.match.starts_at).slice(0, 5), location: cur.match.location || "" }
  });
  await page.reload();
  await measure(page, "3-published");

  const pitch = (await bundle(m.id)).pitches[0];
  await (await adminApi())("POST", `/api/admin/pitches/${pitch.id}/games`, { teamAId: pitch.teams[0].id, teamBId: pitch.teams[1].id, teamAGoals: 1, teamBGoals: 0 });
  await patchMatch(m.id, { status: "finished" });
  await page.reload();
  await measure(page, "4-finished");
  // Clean-up: results must be removed before the round can be deleted.
  await patchMatch(m.id, { status: "teams_published" });
  await q("DELETE FROM game_results WHERE pitch_id = $1", [pitch.id]);
});

test("players panel and activity log (360×780)", async ({ page }) => {
  await adminRound(page);
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await measure(page, "5-players");
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  await page.locator(".seg button", { hasText: "לוג" }).click();
  await measure(page, "6-log");
});
