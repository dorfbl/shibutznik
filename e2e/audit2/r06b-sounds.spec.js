// R06b · A1-06: the match clock's whistle and horn come from the new app's
// own files (/next/sounds/…), not from the classic app's.
import { test } from "@playwright/test";
import { W, login, state } from "./h.js";

test("match clock sounds load from /next/sounds, not the classic app", async ({ page }) => {
  const seen = [];
  page.on("response", (r) => { if (/\.mp3(\?|$)/.test(r.url())) seen.push({ path: new URL(r.url()).pathname, status: r.status() }); });
  await login(page, W().admin.phone);
  await page.locator("nav.dock button", { hasText: "לייב" }).click();
  const clock = page.locator(".slab.timer");
  // Listen before tapping: the sounds load right on the tap.
  const horn = page.waitForResponse((r) => /sounds\/horn\.mp3/.test(r.url()), { timeout: 10_000 }).catch(() => null);
  await clock.getByRole("button", { name: /התחלה|המשך/ }).click();
  await horn;
  await clock.getByRole("button", { name: /עצירה/ }).click();
  await clock.getByRole("button", { name: "איפוס" }).click();
  const ok = (name) => seen.some((x) => x.path === `/next/sounds/${name}.mp3` && x.status === 200);
  state("R06b whistle and horn served from /next/sounds", "whistle · horn", `${ok("whistle") ? "whistle" : "-"} · ${ok("horn") ? "horn" : "-"}`);
  state("R06b nothing loaded from the classic app's files", "[]", JSON.stringify(seen.filter((x) => !x.path.startsWith("/next/")).map((x) => x.path)));
});
