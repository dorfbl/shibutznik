// B8 · Investigation of the intermittent a01 failure ("Element is not
// attached to the DOM" while scrolling to "לא עכשיו" on the push offer).
// Repeats the exact a01 sequence — switch 1 → offer → "לא עכשיו" → switch 2 →
// offer — many times at several CPU speeds and records what the a01 locator
// (.sheet with "לשלוח פוש?") finds at the moment it looks: the NEW offer, or
// the previous offer that is still sliding out (and still tappable).
import { test } from "@playwright/test";
import fs from "node:fs";
import { W, adminApi, patchMatch, login, registrationSwitches, state } from "./h.js";
import { cleanup, round } from "./rh.js";

test.afterAll(cleanup);
const RUNS = Number(process.env.FLAKE_RUNS || 8);

test("a01 push-offer sequence: does the locator ever meet the closing sheet?", async ({ page }) => {
  test.setTimeout(600_000);
  const m = await round("B8 a01", "2031-09-07", { teams: 2, size: 2, open: false });
  const cdp = await page.context().newCDPSession(page);
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await page.locator(".fixture-strip .kpi", { hasText: "7.9" }).first().click().catch(() => {});
  const results = [];
  for (const rate of [1, 4, 6]) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    let closingTappable = 0, secondUsable = 0, a01StyleErrors = 0, maxGap = 0;
    for (let i = 0; i < RUNS; i++) {
      await patchMatch(m.id, { members_can_register: false, one_timers_can_register: false });
      await page.reload();
      await page.locator("nav.dock").waitFor();
      await registrationSwitches(page);
      await page.getByRole("switch").filter({ hasText: "הרשמה למנויים" }).click();
      const offer = page.locator(".sheet", { hasText: "לשלוח פוש?" });
      await offer.first().waitFor({ state: "visible", timeout: 5000 });
      await offer.getByRole("button", { name: "לא עכשיו" }).first().click();
      // 1. Right after answering, while it slides out: can it still be tapped?
      const closing = await page.evaluate(() => {
        const s = [...document.querySelectorAll(".sheet")].find((x) => x.textContent.includes("לשלוח פוש?"));
        return s ? getComputedStyle(s).pointerEvents !== "none" && !s.closest("[inert]") : false;
      });
      if (closing) closingTappable++;
      // 2. a01's next step: the next switch, then "the" offer and its "לא עכשיו", exactly as a01 does it.
      await page.getByRole("switch").filter({ hasText: "הרשמה לחד־פעמיים" }).click();
      if (await offer.first().waitFor({ state: "visible", timeout: 4000 }).then(() => true).catch(() => false)) {
        // How long until the offer that just appeared can be used (ms; it must be a moment, not a state).
        const usableAfter = await page.evaluate(() => new Promise((resolve) => {
          const t0 = performance.now();
          const tick = () => {
            const s = [...document.querySelectorAll(".sheet")].filter((x) => x.textContent.includes("לשלוח פוש?") && x.getAttribute("aria-hidden") !== "true").pop();
            if (s && getComputedStyle(s).pointerEvents !== "none" && !s.closest("[inert]")) return resolve(Math.round(performance.now() - t0));
            if (performance.now() - t0 > 2000) return resolve(-1);
            requestAnimationFrame(tick);
          };
          tick();
        }));
        maxGap = Math.max(maxGap, usableAfter);
        const usable = usableAfter >= 0;
        const btn = offer.getByRole("button", { name: "לא עכשיו" });
        try { await btn.scrollIntoViewIfNeeded({ timeout: 3000 }); await btn.click({ timeout: 3000 }); } catch (e) { a01StyleErrors++; console.log("a01-style error:", e.message.split("\n")[0]); }
        await page.waitForTimeout(600);
        const gone = !(await page.locator(".sheet:not([aria-hidden=true])", { hasText: "לשלוח פוש?" }).count());
        if (usable && gone) secondUsable++; else console.log(`cpu ${rate} run ${i}: usable=${usable} gone=${gone}`);
      }
      await page.waitForTimeout(300);
    }
    const staleMatch = closingTappable, interactiveWhileClosing = closingTappable;
    void staleMatch; void interactiveWhileClosing;
    results.push({ cpu: rate, runs: RUNS, closingSheetTappable: closingTappable, nextOfferUsable: secondUsable, maxMsUntilUsable: maxGap, a01StyleErrors });
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  console.table(results);
  fs.writeFileSync(new URL(`../audit2-report/b8-a01-flake-${process.env.FLAKE_LABEL || "now"}.json`, import.meta.url), JSON.stringify(results, null, 2));
  state(`B8 a01 investigation: a closing sheet is never tappable; the next offer is always usable; no a01-style error`, `0 · ${3 * RUNS} · 0`,
    `${results.reduce((n, r) => n + r.closingSheetTappable, 0)} · ${results.reduce((n, r) => n + r.nextOfferUsable, 0)} · ${results.reduce((n, r) => n + r.a01StyleErrors, 0)}`);
  await adminApi();
});
