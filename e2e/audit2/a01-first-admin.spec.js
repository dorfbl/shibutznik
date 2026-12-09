// A01 · First-time admin: from empty club to an open round — measured, not just executed.
import { test, expect } from "@playwright/test";
import { W, login, flow, finding, shot, state, adminState, sheet, toast, coverage, registrationSwitches } from "./h.js";

test("first-time admin: open the first round and open registration (taps, prompts, discoverability)", async ({ page }) => {
  await login(page, W().admin.phone);
  const f = flow(page, "Admin · open first round + registration", "first-time admin");
  // Where does a first-time admin land? Is the next step obvious?
  const landed = await page.locator("nav.dock button[aria-current=true]").innerText();
  f.note("landsOn", landed.trim());
  await f.tap(page.getByRole("button", { name: "פתיחת מחזור ראשון" }), { sheet: true });
  const s = sheet(page);
  await f.type(s.getByLabel("שם המחזור"), "מחזור פתיחה");
  await f.type(s.getByLabel("תאריך"), "2026-12-08");
  await f.type(s.getByLabel("מיקום"), "מגרש התיכון");
  await f.tap(s.getByRole("button", { name: "פתיחת המחזור" }));
  await expect(page.locator(".stage.now")).toContainText("הרשמה");
  // Is registration open after creating the round? (Since the Batch 5
  // follow-up the switches open from the stage's "פתיחת ההרשמה" button /
  // the registration chip — counted as a tap.)
  const warned = await page.locator(".stage.now").getByText(/ההרשמה סגורה|סגורה/).count();
  const openBtn = page.locator(".stage.now").getByRole("button", { name: "פתיחת ההרשמה" });
  if (await openBtn.isVisible().catch(() => false)) await f.tap(openBtn, { sheet: true });
  else await registrationSwitches(page);
  const startedClosed = (await page.getByRole("switch").filter({ hasText: "הרשמה למנויים" }).getAttribute("aria-checked")) === "false"
    && (await page.getByRole("switch").filter({ hasText: "הרשמה לחד־פעמיים" }).getAttribute("aria-checked")) === "false";
  let prompts = 0;
  for (const label of ["הרשמה למנויים", "הרשמה לחד־פעמיים"]) {
    await f.tap(page.getByRole("switch").filter({ hasText: label }));
    const offer = page.locator(".sheet", { hasText: "לשלוח פוש?" });
    if (await offer.waitFor({ state: "visible", timeout: 3000 }).then(() => true).catch(() => false)) { prompts++; await f.tap(offer.getByRole("button", { name: "לא עכשיו" }), { confirm: true }); }
  }
  const m = f.done({ pushPrompts: prompts });
  await shot(page, "a01-round-open");
  const a = await adminState();
  state("A01 new round exists, registration open for both groups", "true/true", `${a.activeMatch.match.members_can_register}/${a.activeMatch.match.one_timers_can_register}`);
  state("A01 roster visible to players by default", "false (admin decides)", String(a.activeMatch.match.roster_published), true);
  if (startedClosed && !warned) finding({
    id: "N-A01", area: "Admin · new round", severity: "medium", persona: "first-time admin",
    title: "A new round opens with registration closed — and nothing says so",
    steps: ["Log in as a new admin", "Tap 'פתיחת מחזור ראשון', fill name/date/place, tap 'פתיחת המחזור'", "Look at the stage track"],
    expected: "Either registration opens with the round, or the round screen clearly says 'ההרשמה סגורה — פתחו אותה כדי שיוכלו להירשם' next to the switches.",
    actual: `Both registration switches start off with no warning. Players who open the app see a closed ticket. Getting to an open round took ${m.taps} taps, ${m.typed} fields and ${prompts} push prompts the admin had to dismiss.`,
    impact: "A first-time admin can announce a round that nobody can register for. The two push prompts make opening registration three steps per switch.",
    fix: "Add 'פתיחת ההרשמה' as a toggle in the new-round sheet (default on), and ask about pushing once for both groups.",
    shot: "shots/a01-round-open.png"
  });
});

test("first-time admin: how far is the invite link?", async ({ page }) => {
  await login(page, W().admin.phone);
  const f = flow(page, "Admin · find & copy the invite link", "first-time admin");
  await f.tap(page.locator("nav.dock button", { hasText: "ניהול" }));
  // The shortest route the app offers: since Batch 5 the invite card is on top
  // of the players panel (the old route was מועדון → הגדרות).
  const inPlayers = await page.locator(".seg button", { hasText: "שחקנים" }).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  if (inPlayers) await f.tap(page.locator(".seg button", { hasText: "שחקנים" }).first());
  if (!inPlayers || !(await page.locator("#invite-card").waitFor({ timeout: 3000 }).then(() => true).catch(() => false))) {
    await f.tap(page.locator(".seg button", { hasText: "מועדון" }).first());
    await f.tap(page.locator(".seg button", { hasText: "הגדרות" }));
  }
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await f.tap(page.getByRole("button", { name: /העתקה/ }).first());
  await toast(page, "הקישור הועתק");
  const m = f.done();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  state("A01 invite link points at the new app", "/?code=TUE226", link.replace(/^https?:\/\/[^/]+/, ""), /^https?:\/\/[^/]+\/\?code=TUE226$/i.test(link));
  if (m.taps >= 4) finding({
    id: "N-A02", area: "Admin · onboarding", severity: "low", persona: "first-time admin",
    title: "The invite link is buried in Club → Settings",
    steps: ["Log in as admin", "Look for a way to invite players from the round or players screen"],
    expected: "An 'הזמנת שחקנים' action where admins need it: the empty players list, the first-round empty state, the queue's 'add' sheet.",
    actual: `Only reachable via ניהול → מועדון → הגדרות → העתקה (${m.taps} taps), below the fold on a phone. The players panel and 'add to round' sheet have no invite option.`,
    impact: "Growing the club is the first job of a new admin; hiding the link slows onboarding.",
    fix: "Add an invite button to the players panel header and the queue's add sheet; keep settings as the full view."
  });
});

test("first-time admin: is there any 'how it works' guidance on the stage track?", async ({ page }) => {
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  const txt = await page.locator(".stages").innerText();
  const explains = /מגרש מלא|נבנות|כש/.test(txt);
  coverage("Onboarding", "Stage track explains what each stage needs", explains ? "passed" : "failed", txt.replace(/\s+/g, " ").slice(0, 120));
  await shot(page, "a01-stage-help", true);
});
