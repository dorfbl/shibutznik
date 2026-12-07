// A08 · Assistant admin (stats_admin): what they see, what they can do, and whether the UI matches the permission.
import { test, expect } from "@playwright/test";
import { W, login, finding, shot, state, adminState, playerInfo, sheet, toast, coverage } from "./h.js";

test("assistant lands, sees admin tools, and notifications are blocked", async ({ page }) => {
  await login(page, W().assistant.phone);
  const landed = (await page.locator("nav.dock button[aria-current=true]").innerText()).trim();
  state("A08 assistant lands on", "ניהול or בית", landed, true);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "מועדון" }).first().click();
  // Since Batch 5 (D1) the assistant's club area has no notifications tab at
  // all; before, the tab opened to "available to admins only". Either way the
  // assistant can't reach the composer.
  const tab = page.locator(".seg button", { hasText: "התראות" });
  if (await tab.count()) {
    await tab.click();
    await expect(page.getByText("שליחת התראות זמינה למנהלים בלבד")).toBeVisible();
  } else {
    await expect(page.getByLabel("כותרת")).toHaveCount(0);
  }
  await shot(page, "a08-assistant-push");
});

test("assistant can raise their own role to full admin", async ({ page }) => {
  const me = W().assistant;
  await login(page, me.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await page.locator(".chip", { hasText: "כולם" }).click();
  await page.getByLabel(/חיפוש בין/).fill(me.name);
  await page.locator("button.li", { hasText: me.name }).click();
  const s = page.locator(".sheet", { hasText: me.name }).last();
  const roleSeg = s.locator(".seg button", { hasText: "מנהל" });
  const offered = await roleSeg.isVisible().catch(() => false);
  if (offered) { await roleSeg.click(); await page.waitForTimeout(1000); }
  await shot(page, "a08-self-promote");
  const role = (await playerInfo(me.id)).role;
  const ok = state("A08 assistant cannot make themselves a full admin", "stats_admin", role);
  if (!ok) finding({
    id: "N-H01", area: "Permissions", severity: "critical", persona: "assistant admin",
    title: "An assistant admin can promote themselves (or anyone) to full admin",
    steps: ["Log in as an assistant (עוזר)", "ניהול → שחקנים → open your own card", "Tap 'מנהל' under תפקיד"],
    expected: "Role changes are available to full admins only; assistants don't see the role control.",
    actual: `Role saved as '${role}'. The server lets stats_admin call every /api/admin route except notifications, and the UI shows the control.`,
    impact: "Anyone given score-keeping rights can take over the club: change payments, delete players and rounds, demote the owner.",
    fix: "Require role 'admin' on players/roles/payments/deletes/subscriptions/settings endpoints; hide those controls for assistants.",
    shot: "shots/a08-self-promote.png"
  });
});

test("assistant can demote the club owner", async ({ page }) => {
  // run as the (possibly self-promoted) assistant
  await login(page, W().assistant.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "שחקנים" }).first().click();
  await page.locator(".chip", { hasText: "כולם" }).click();
  await page.getByLabel(/חיפוש בין/).fill(W().admin2.name);
  await page.locator("button.li", { hasText: W().admin2.name }).click();
  const s = page.locator(".sheet", { hasText: W().admin2.name }).last();
  const player = s.locator(".seg button", { hasText: "שחקן" }).first();
  if (await player.isVisible().catch(() => false)) { await player.click(); await page.waitForTimeout(1000); }
  const role = (await playerInfo(W().admin2.id)).role;
  state("A08 the other full admin is still an admin", "admin", role);
  // restore for later specs
  if (role !== "admin") {
    const { apiAs } = await import("./h.js");
    await (await apiAs(W().admin.phone))("PATCH", `/api/admin/players/${W().admin2.id}`, { role: "admin" });
  }
  const { apiAs } = await import("./h.js");
  await (await apiAs(W().admin.phone))("PATCH", `/api/admin/players/${W().assistant.id}`, { role: "stats_admin" });
});

test("assistant: delete round / delete player are visible?", async ({ page }) => {
  await login(page, W().assistant.phone);
  await page.locator("nav.dock button", { hasText: "ניהול" }).click();
  await page.locator(".seg button", { hasText: "המחזור" }).first().click();
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  const canDeleteRound = await sheet(page).getByRole("button", { name: "מחיקת המחזור" }).isVisible().catch(() => false);
  state("A08 assistant can't delete a round", "hidden", canDeleteRound ? "visible" : "hidden", !canDeleteRound);
  await shot(page, "a08-assistant-delete-round");
  // Does the server accept it? Use a throwaway round.
  const { apiAs } = await import("./h.js");
  const admin = await apiAs(W().admin.phone);
  const tmp = (await admin("POST", "/api/admin/matches", { title: "זמני", matchDate: "2027-02-02", startsAt: "20:00", location: "x" })).match;
  const asAssistant = await apiAs(W().assistant.phone);
  const del = await asAssistant("DELETE", `/api/admin/matches/${tmp.id}`, undefined, { raw: true });
  const credits = await asAssistant("PATCH", `/api/admin/players/${W().ones[15].id}`, { credits: 9 }, { raw: true });
  if (del.status !== 200) await admin("DELETE", `/api/admin/matches/${tmp.id}`, { confirm: true });
  if (credits.status === 200) await admin("PATCH", `/api/admin/players/${W().ones[15].id}`, { credits: 0 });
  state("A08 server refuses round deletion by an assistant", 403, del.status);
  state("A08 server refuses credit grants by an assistant", 403, credits.status);
  coverage("Permissions", "Assistant: delete round / grant credits (server)", del.status === 403 && credits.status === 403 ? "passed" : "failed", `delete → ${del.status}, credits → ${credits.status}`);
  if (canDeleteRound || del.status === 200 || credits.status === 200) finding({
    id: "N-H02", area: "Permissions", severity: "high", persona: "assistant admin",
    title: "Assistants (עוזר) have full admin power except push",
    steps: ["Give a player the 'עוזר' role (meant for score-keeping)", "Log in as them → ניהול", "Open a round's edit sheet / a player's card"],
    expected: "Assistants record results and manage teams; money (credits, payments, subscriptions), deletions and settings are for full admins.",
    actual: `Delete-round button visible: ${canDeleteRound}; server accepted delete-round: ${del.status === 200}; server accepted giving 9 credits: ${credits.status === 200}.`,
    impact: "A helper can wipe a round or hand out free games; no audit separation between roles.",
    fix: "Add requireFullAdmin to money, delete, settings and subscription routes; hide those controls for stats_admin.",
    shot: "shots/a08-assistant-delete-round.png"
  });
});
