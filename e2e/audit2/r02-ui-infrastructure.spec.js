// R02 · Remediation batch 2 — shared Sheet, Back button, auto-refresh, error recovery.
// Each test makes its own round (latest date → the active one on the admin
// screen) with a few registrations, and deletes it afterwards. Push offers
// are always answered "לא עכשיו"; push keys are blank in this environment.
import { test, expect } from "@playwright/test";
import { W, apiAs, adminApi, apiFixture, bundle, login, adminHome, sheet, toast, state, shot, ticket, swipe } from "./h.js";

const made = [];
test.afterEach(async () => {
  const a = await adminApi();
  while (made.length) await a("DELETE", `/api/admin/matches/${made.pop()}`, { confirm: true }, { raw: true });
});
async function activeRound(date = "2027-09-05") {
  const m = await apiFixture({ title: `R02 ${date}`, date, teams: 2, size: 2 });
  made.push(m.id);
  for (const p of W().ones.slice(0, 3)) await (await apiAs(p.phone))("POST", `/api/matches/${m.id}/register`, { attending: true });
  return m;
}
const queueSheet = (page) => page.locator(".sheet", { hasText: "הנרשמים" }).first();
const addSheet = (page) => page.locator(".sheet", { hasText: "מי מצטרף?" });
async function openQueue(page) {
  await adminHome(page);
  await page.getByRole("button", { name: "ניהול רשימת הנרשמים" }).click();
  await expect(queueSheet(page)).toBeVisible();
}
const dockCurrent = (page) => page.locator("nav.dock button[aria-current=true]").innerText().then((t) => t.trim());

test("nested sheets: adding a player closes only the add sheet; the queue stays open (A1-01/A1-14)", async ({ page }) => {
  const m = await activeRound();
  await openQueue(page);
  await queueSheet(page).getByRole("button", { name: "הוספה" }).click();
  await expect(addSheet(page)).toBeVisible();
  const newcomer = W().ones[5];
  await addSheet(page).getByLabel("חיפוש שחקן").fill(newcomer.name.split(" ")[0]);
  await addSheet(page).getByRole("button", { name: new RegExp(newcomer.name) }).click();
  await toast(page, "נוסף");
  await page.waitForTimeout(800);
  state("R02 add player: the add sheet closes", 0, await addSheet(page).count());
  state("R02 add player: the queue sheet stays open", 1, await queueSheet(page).count());
  const reg = (await bundle(m.id)).registrations.find((r) => r.player_id === newcomer.id);
  state("R02 add player: registration saved", true, Boolean(reg));
  // A confirm opened from inside the queue, answered "no", leaves the queue open.
  await queueSheet(page).locator("button.li").first().click();
  await queueSheet(page).getByRole("button", { name: "הוצאה" }).click();
  const confirmSheet = page.locator(".sheet", { hasText: "להוציא את" });
  await expect(confirmSheet).toBeVisible();
  await confirmSheet.getByRole("button", { name: "סגירה" }).click();
  await page.waitForTimeout(800);
  state("R02 cancelling a confirm inside the queue keeps the queue open", 1, await queueSheet(page).count());
  await shot(page, "r02-nested-sheets");
});

test("Back closes only the topmost sheet, then walks back through tabs (N-I04)", async ({ page }) => {
  await activeRound("2027-09-12");
  await openQueue(page);
  await queueSheet(page).getByRole("button", { name: "הוספה" }).click();
  await expect(addSheet(page)).toBeVisible();
  await page.goBack(); await page.waitForTimeout(700);
  state("R02 Back #1 closes the add sheet only", "add closed · queue open", `${await addSheet(page).count() ? "add open" : "add closed"} · ${await queueSheet(page).count() ? "queue open" : "queue closed"}`);
  await page.goBack(); await page.waitForTimeout(700);
  state("R02 Back #2 closes the queue, stays on ניהול", "no sheet · ניהול", `${await page.locator(".sheet").count() ? "sheet open" : "no sheet"} · ${await dockCurrent(page)}`);
  // Tabs: ניהול → טבלה → הרכב, then Back twice.
  await page.locator("nav.dock button", { hasText: "טבלה" }).click(); await page.waitForTimeout(300);
  await page.locator("nav.dock button", { hasText: "הרכב" }).click(); await page.waitForTimeout(300);
  await page.goBack(); await page.waitForTimeout(600);
  state("R02 Back from הרכב → טבלה", "טבלה", await dockCurrent(page));
  await page.goBack(); await page.waitForTimeout(600);
  state("R02 Back from טבלה → ניהול", "ניהול", await dockCurrent(page));
  state("R02 still inside the app after Back", true, page.url().includes("/next"));
});

test("postponing: the sheet opened right after another closes stays open until answered (A1-12)", async ({ page }) => {
  // Batch 3 moved date changes of rounds with registrants into the postpone
  // sheet (D4). The A1-12 pattern — a sheet opened as the previous one
  // closes — is now edit sheet → postpone sheet.
  const m = await activeRound("2027-09-19");
  await adminHome(page);
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  await sheet(page).getByText("שינוי מועד או מקום נעשה דרך").click();
  const pp = page.locator(".sheet", { hasText: "תאריך חדש" });
  await expect(pp).toBeVisible();
  await page.waitForTimeout(1500);
  state("R02 postpone sheet still open 1.5 s after the edit sheet closed", true, await pp.isVisible());
  await pp.getByLabel("תאריך חדש").fill("2027-09-20");
  await pp.getByRole("switch").filter({ hasText: "לבקש אישור הגעה מחדש" }).click(); // plain move, no reconfirmation
  await pp.getByRole("button", { name: "דחיית המחזור" }).click();
  await toast(page, "המחזור נדחה");
  await page.waitForTimeout(600);
  state("R02 after saving no sheet is left open", 0, await page.locator(".sheet").count());
  const saved = (await bundle(m.id)).match;
  state("R02 new date saved", "2027-09-20", new Date(saved.match_date).getDate() === 20 ? "2027-09-20" : String(saved.match_date));
});

test("keyboard: sheets take focus, trap Tab, Escape closes only the top one, focus returns (N-J01)", async ({ page }) => {
  await activeRound("2027-09-26");
  await openQueue(page);
  await queueSheet(page).getByRole("button", { name: "הוספה" }).click();
  await expect(addSheet(page)).toBeVisible();
  await page.waitForTimeout(300);
  const inTop = await page.evaluate(() => Boolean(document.activeElement?.closest(".sheet")?.textContent.includes("מי מצטרף")));
  for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
  const stayed = await page.evaluate(() => Boolean(document.activeElement?.closest(".sheet")?.textContent.includes("מי מצטרף")));
  await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  const afterEsc = `${await addSheet(page).count() ? "add open" : "add closed"} · ${await queueSheet(page).count() ? "queue open" : "queue closed"}`;
  const appInert = await page.evaluate(() => document.querySelector(".app")?.inert === true);
  await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  const returned = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 30));
  state("R02 focus moves into the newest sheet", true, inTop);
  state("R02 Tab stays inside the top sheet", true, stayed);
  state("R02 Escape closes only the top sheet", "add closed · queue open", afterEsc);
  state("R02 background is inert while a sheet is open", true, appInert);
  state("R02 after the last Escape focus returns to the opener", "ניהול רשימת הנרשמים", returned);
});

test("auto-refresh: an open sheet and unsaved typing survive while another admin's change arrives (N-B04)", async ({ page }) => {
  const m = await activeRound("2027-10-03");
  await openQueue(page);
  const before = await queueSheet(page).innerText();
  // Another admin adds a player through the API.
  const newcomer = W().ones[6];
  await (await apiAs(W().admin2.phone))("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: newcomer.id, status: "standby" });
  const t0 = Date.now();
  let seen = false;
  while (Date.now() - t0 < 14_000) {
    // The queue may seat the newcomer or keep them waiting — look in both lists.
    for (const tabName of [/במגרש/, /המתנה/]) {
      await queueSheet(page).getByRole("tab", { name: tabName }).click().catch(() => {});
      if ((await queueSheet(page).innerText()).includes(newcomer.name)) { seen = true; break; }
    }
    if (seen) break;
    await page.waitForTimeout(500);
  }
  state("R02 open queue shows another admin's change within 14 s, sheet still open", "shown · open",
    `${seen ? `shown after ${((Date.now() - t0) / 1000).toFixed(0)}s` : "not shown"} · ${await queueSheet(page).count() ? "open" : "closed"}`,
    seen && (await queueSheet(page).count()) === 1);
  expect(before).not.toContain(newcomer.name);
  await queueSheet(page).getByRole("button", { name: "סגירה" }).click();
  // Unsaved typing in the round editor survives refreshes.
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  await sheet(page).getByLabel("הודעה לשחקנים (באנר)").fill("טיוטה שלא נשמרה");
  await (await apiAs(W().admin2.phone))("POST", `/api/admin/matches/${m.id}/registrations`, { playerId: W().ones[7].id, status: "standby" });
  await page.waitForTimeout(12_000);
  state("R02 unsaved banner text survives a background refresh", "טיוטה שלא נשמרה", await sheet(page).getByLabel("הודעה לשחקנים (באנר)").inputValue());
});

test("errors: 500 and offline give Hebrew messages; a failed save keeps the form; retry saves", async ({ page, context }) => {
  const m = await activeRound("2027-10-10");
  await adminHome(page);
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  // (Batch 3: with players registered, date/time/place go through the
  // postpone sheet; the banner is still edited here.)
  await sheet(page).getByLabel("הודעה לשחקנים (באנר)").fill("הודעה חדשה R02");
  await page.route(`**/api/admin/matches/${m.id}`, (route) => (route.request().method() === "PATCH"
    ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Internal Server Error" }) })
    : route.continue()));
  await sheet(page).getByRole("button", { name: "שמירה" }).click();
  await page.waitForTimeout(800);
  const msg = (await page.locator(".toasts").innerText()).replace(/\s+/g, " ");
  state("R02 500 → Hebrew message (no raw English)", "Hebrew", /[א-ת]/.test(msg) && !/Internal Server Error/.test(msg) ? "Hebrew" : msg);
  state("R02 failed save keeps the sheet and the typed value", "open · הודעה חדשה R02",
    `${await sheet(page).count() ? "open" : "closed"} · ${await sheet(page).getByLabel("הודעה לשחקנים (באנר)").inputValue().catch(() => "-")}`);
  await page.unroute(`**/api/admin/matches/${m.id}`);
  // Offline: bar + message, nothing saved.
  await context.setOffline(true);
  await page.waitForTimeout(300);
  await sheet(page).getByRole("button", { name: "שמירה" }).click();
  await page.waitForTimeout(800);
  const offlineMsg = (await page.locator(".toasts").innerText()).replace(/\s+/g, " ");
  state("R02 offline → 'אין חיבור' message and the offline bar", "message · bar",
    `${/אין חיבור/.test(offlineMsg) ? "message" : offlineMsg} · ${await page.locator(".offline-bar").isVisible() ? "bar" : "no bar"}`);
  await shot(page, "r02-offline");
  await context.setOffline(false);
  await page.waitForTimeout(500);
  await sheet(page).getByRole("button", { name: "שמירה" }).click();
  await toast(page, "המחזור עודכן");
  state("R02 retry after recovery saves the kept value", "הודעה חדשה R02", (await bundle(m.id)).match.banner);
});

test("expired session: back to login, told why, phone kept", async ({ page }) => {
  const p = W().members[3];
  await login(page, p.phone);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("sq:session")); s.token = s.token.slice(0, -6) + "AAAAAA"; localStorage.setItem("sq:session", JSON.stringify(s)); });
  await page.reload();
  await expect(page.locator("button.big-cta")).toBeVisible();
  const body = await page.locator("body").innerText();
  state("R02 expired session → login with 'פג תוקף' and the phone filled in", "explained · phone kept",
    `${/פג תוקף/.test(body) ? "explained" : "not explained"} · ${(await page.locator("input[inputmode=tel]").inputValue()) === p.phone ? "phone kept" : "phone empty"}`);
  await shot(page, "r02-expired");
});

test("day theme at 320px: nested sheets fit the screen and close correctly", async ({ page }) => {
  await activeRound("2027-10-17");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => localStorage.setItem("sq:theme", "day"));
  await openQueue(page);
  await queueSheet(page).getByRole("button", { name: "הוספה" }).click();
  await expect(addSheet(page)).toBeVisible();
  const overflow = await page.evaluate(() => [...document.querySelectorAll(".sheet")].some((s) => s.scrollWidth > s.clientWidth + 1) || document.documentElement.scrollWidth > innerWidth + 1);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  await shot(page, "r02-320-day");
  await addSheet(page).getByRole("button", { name: "סגירה" }).click();
  await page.waitForTimeout(600);
  state("R02 320px day theme: no sideways overflow in nested sheets", "day · no overflow", `${theme} · ${overflow ? "overflow" : "no overflow"}`);
  state("R02 320px: closing the add sheet with ✕ keeps the queue", 1, await queueSheet(page).count());
});
