// A11 · Layout beyond the phone: 360/430 sheets in day mode, 768/1024 tablet, 1280/1920 desktop.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { W, login, finding, shot, state, overflowAt, coverage, tab } from "./h.js";

const SIZES = [[360, 780], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]];

for (const [w, h] of SIZES) {
  test(`player + admin at ${w}×${h}`, async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 1280, locale: "he-IL" });
    const page = await ctx.newPage();
    await login(page, W().admin.phone);
    const res = {};
    for (const [label, id] of [["בית", "home"], ["טבלה", "stats"], ["ניהול", "admin"]]) {
      await page.locator("nav.dock button", { hasText: label }).click();
      await page.waitForTimeout(700);
      const o = await overflowAt(page);
      const layout = await page.evaluate(() => { const r = document.querySelector("main")?.getBoundingClientRect(); return { mainW: Math.round(r?.width || 0) }; });
      res[id] = { scroll: o.scrollW - o.vw, ...layout };
      await shot(page, `a11-${id}-${w}`);
    }
    if (w >= 1024) {
      const used = res.home.mainW / w;
      state(`A11 ${w}px: home uses the width`, "> 45% of the screen", `${Math.round(used * 100)}%`, used > 0.45);
      const dock = await page.locator("nav.dock").boundingBox();
      state(`A11 ${w}px: navigation placement`, "side or top nav on large screens", `bottom dock at y=${Math.round(dock.y)}`, dock.y < h / 2);
      if (w === 1280 && used <= 0.45 && dock.y > h / 2) finding({
        id: "N-K01", area: "Layout", severity: "low", persona: "admin on a laptop/tablet",
        title: "On tablets and desktops the app stays a phone-width column with a bottom dock",
        steps: ["Open /next/ on a 1280px screen as admin"],
        expected: "Admin work (queue, team builder, results) uses the space: side navigation, wider tables, team builder in columns.",
        actual: `Home content uses ${Math.round(used * 100)}% of the width; the dock floats at the bottom of the screen.`,
        impact: "Admins who prepare teams on a laptop scroll much more than needed.",
        fix: "From 1024px: side rail navigation, team builder as one column per team with the bench beside them.",
        shot: "shots/a11-admin-1280.png"
      });
    }
    for (const [id, r] of Object.entries(res)) state(`A11 ${w}px ${id}: no sideways scroll`, 0, r.scroll, r.scroll <= 0);
    await ctx.close();
  });
}

test("day theme + RTL: sheets at 360px pass contrast?", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4217/next/", viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem("sq:theme", "day"));
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await page.locator("button.li", { hasText: "נרשמים ותור" }).click();
  await page.waitForTimeout(700);
  const axe = await new AxeBuilder({ page }).include(".sheet").withTags(["wcag2aa"]).analyze();
  const cc = axe.violations.find((v) => v.id === "color-contrast");
  await shot(page, "a11-day-queue-360");
  state("A11 day theme: queue sheet contrast", "0 failing nodes", cc ? `${cc.nodes.length} failing (${cc.nodes[0].target.join(" ")})` : "0", !cc);
  const dir = await page.evaluate(() => getComputedStyle(document.querySelector(".sheet")).direction);
  state("A11 sheets render RTL", "rtl", dir);
  await ctx.close();
});
