// X · Same core journey in Chromium, Firefox and WebKit (Safari engine): login, ticket, swipe, sheet, live/table, layout.
import { test, expect } from "@playwright/test";
import { W, login, shot, state, bundle, ticket, overflowAt, watchConsole, apiAs, settled } from "./h.js";

test("core journey renders and works", async ({ page, browserName }, info) => {
  const idx = { chromium: 13, firefox: 14, webkit: 15 }[browserName] ?? 13;
  const p = W().ones[idx];
  const errors = watchConsole(page);
  await login(page, p.phone);
  await shot(page, `x-${info.project.name}-home`);
  const o = await overflowAt(page);
  state(`X ${info.project.name}: home fits width`, 0, o.scrollW - o.vw);
  const font = await page.evaluate(() => getComputedStyle(document.querySelector(".club-name") || document.body).fontFamily);
  state(`X ${info.project.name}: display font applied`, "Karantina", font.split(",")[0].replace(/"/g, ""), /Karantina/.test(font));
  // Swipe-to-register with a real pointer drag
  const before = (await bundle()).registrations.find((r) => r.player_id === p.id);
  if (!before && await ticket(page).locator(".swipe").isVisible().catch(() => false)) {
    const track = ticket(page).locator(".swipe");
    await track.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await settled(track.locator(".knob")); // same condition as the other swipe helpers (Batch 5)
    const t = await track.boundingBox(); const k = await track.locator(".knob").boundingBox();
    await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2); await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(k.x + k.width / 2 + ((t.x + 20 - (k.x + k.width / 2)) * i) / 12, k.y + k.height / 2);
    await page.mouse.up(); await page.waitForTimeout(1800);
    const reg = (await bundle()).registrations.find((r) => r.player_id === p.id);
    state(`X ${info.project.name}: swipe-to-register works`, "registered", reg?.status || "nothing", Boolean(reg));
  }
  // Sheet open/close
  await page.getByRole("button", { name: "הפרופיל שלי" }).click();
  await expect(page.locator(".sheet")).toBeVisible();
  await shot(page, `x-${info.project.name}-sheet`);
  await page.locator(".sheet .sheet-head").getByRole("button", { name: "סגירה" }).click();
  // Gone once its slide-out has finished (a condition, up to 3 s — software-rendered WebKit is slower).
  await page.locator(".sheet").first().waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  state(`X ${info.project.name}: sheet closes`, 0, await page.locator(".sheet").count());
  await page.locator("nav.dock button", { hasText: "טבלה" }).click();
  await page.waitForTimeout(800);
  await shot(page, `x-${info.project.name}-table`);
  state(`X ${info.project.name}: no console errors`, 0, errors.length, errors.length === 0);
});
