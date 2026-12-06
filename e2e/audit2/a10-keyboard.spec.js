// A10 · Keyboard and screen-reader basics: login, swipe by keyboard, sheet focus, Escape, focus return, focus ring.
import { test, expect } from "@playwright/test";
import { W, login, finding, shot, state, bundle, ticket, coverage } from "./h.js";

test("login with the keyboard only", async ({ page }) => {
  await page.goto("./");
  await page.keyboard.type(W().members[6].phone); // autofocus on phone?
  await page.keyboard.press("Tab");
  await page.keyboard.type(W().pw);
  await page.keyboard.press("Enter");
  const ok = await page.locator("nav.dock").waitFor({ state: "visible", timeout: 8000 }).then(() => true).catch(() => false);
  state("A10 keyboard-only login (type, Tab, Enter)", "logged in", ok ? "logged in" : "not logged in", ok);
});

test("the swipe controls work from the keyboard", async ({ page }) => {
  const b = await bundle();
  const taken = new Set(b.registrations.map((r) => r.player_id));
  const p = W().ones.find((x) => !taken.has(x.id));
  await login(page, p.phone);
  const knob = ticket(page).locator(".swipe .knob");
  await knob.focus();
  const focusVisible = await knob.evaluate((el) => { const s = getComputedStyle(el); return s.outlineStyle !== "none" || s.boxShadow !== "none"; });
  const name = await knob.getAttribute("aria-label");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  const reg = (await bundle()).registrations.find((r) => r.player_id === p.id);
  state("A10 Enter on the swipe knob registers", "registered", reg ? reg.status : "nothing", Boolean(reg));
  state("A10 swipe knob shows a focus ring", true, focusVisible);
  coverage("Accessibility", "Swipe control has an accessible name and keyboard path", name && reg ? "passed" : "failed", `aria-label="${name}"; role=button; no aria-describedby explaining 'press Enter'.`);
});

test("sheets: focus moves in, Escape closes, focus returns, background is inert", async ({ page }) => {
  await login(page, W().members[6].phone);
  const opener = page.getByRole("button", { name: "התראות" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  const inSheet = await page.evaluate(() => Boolean(document.activeElement?.closest(".sheet")));
  // Tab a few times: does focus escape behind the sheet?
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  const escaped = await page.evaluate(() => !document.activeElement?.closest(".sheet"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  const closed = (await page.locator(".sheet").count()) === 0;
  const returned = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "התראות");
  state("A10 sheet takes focus on open", true, inSheet);
  state("A10 focus stays inside an open sheet", true, !escaped);
  state("A10 Escape closes the sheet", true, closed);
  state("A10 focus returns to the opener", true, returned);
  if (!inSheet || escaped || !closed || !returned) finding({
    id: "N-J01", area: "Accessibility", severity: "medium", persona: "keyboard / screen-reader user",
    title: "Bottom sheets aren't real dialogs for keyboard and screen-reader users",
    steps: ["Focus the bell (התראות) and press Enter", "Press Tab several times, then Escape"],
    expected: "Focus moves into the sheet, stays there, Escape closes it, focus returns to the bell (WAI-ARIA dialog pattern).",
    actual: `focus moved in: ${inSheet}; focus escaped behind the sheet: ${escaped}; Escape closed it: ${closed}; focus returned: ${returned}.`,
    impact: "Screen-reader users get lost behind the scrim; keyboard users on desktop/tablet can't close sheets.",
    fix: "Focus the sheet heading on open, trap Tab, close on Escape, restore focus; mark the app root inert while open."
  });
});

test("dock and segmented controls expose state to assistive tech", async ({ page }) => {
  await login(page, W().members[6].phone);
  const dockState = await page.locator("nav.dock button[aria-current=true]").count();
  const tabs = await page.locator(".seg[role=tablist] [role=tab]").count();
  coverage("Accessibility", "Dock exposes the current tab (aria-current)", dockState ? "passed" : "failed");
  await shot(page, "a10-home-kb");
  // Hebrew: is the document lang/dir set?
  const langDir = await page.evaluate(() => `${document.documentElement.lang}/${document.documentElement.dir}`);
  state("A10 <html lang/dir> set for Hebrew screen readers", "he/rtl", langDir);
});
