// A09 · Offline, slow network, server errors, expired sessions, back button, reload, double taps.
import { test, expect } from "@playwright/test";
import { W, login, finding, shot, state, adminState, bundle, apiAs, ticket, swipe, sheet, toast, adminHome, coverage } from "./h.js";

const freePlayer = async () => {
  const b = await bundle();
  const taken = new Set(b.registrations.map((r) => r.player_id));
  return W().ones.find((p) => !taken.has(p.id));
};

test("offline while registering: clear message, nothing half-done, recovers when back online", async ({ page, context }) => {
  const p = await freePlayer();
  await login(page, p.phone);
  await context.setOffline(true);
  await swipe(page, ticket(page));
  await page.waitForTimeout(1500);
  const toasts = await page.locator(".toasts").innerText().catch(() => "");
  await shot(page, "a09-offline-register");
  const clear = /חיבור|אינטרנט|רשת|offline/i.test(toasts);
  state("A09 offline register → clear connection message", "mentions connection", toasts.replace(/\s+/g, " ").slice(0, 80) || "(no message)", clear);
  if (!clear) finding({
    id: "N-I01", area: "Resilience", severity: "medium", persona: "one-time player",
    title: "Registering with no signal shows a technical or empty error",
    steps: ["Open the app, then lose signal (pitch-side is a weak-signal place)", "Swipe 'אני מגיע'"],
    expected: "'אין חיבור — ננסה שוב כשתחזור הרשת' and the ball returns to start, or the action is queued.",
    actual: `Message shown: "${toasts.replace(/\s+/g, " ").slice(0, 80) || "nothing"}".`,
    impact: "Players think they registered when they didn't.",
    fix: "Map fetch TypeError to a friendly offline message; listen to 'online' and offer retry.",
    shot: "shots/a09-offline-register.png"
  });
  await context.setOffline(false);
  await page.waitForTimeout(1000);
  const reg = (await bundle()).registrations.find((r) => r.player_id === p.id);
  state("A09 nothing registered while offline", "no registration", reg ? reg.status : "no registration", !reg);
  const offlineBanner = await page.getByText(/אין חיבור|לא מחובר/).count();
  coverage("Resilience", "Offline banner / state indicator", offlineBanner ? "passed" : "failed", offlineBanner ? "" : "No global offline indicator.");
});

test("slow network: double tap on 'פתיחת המחזור' creates one round", async ({ page }) => {
  const count0 = (await adminState()).fixtures.length;
  await adminHome(page);
  await page.route("**/api/admin/matches", async (route) => { if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
  await page.locator(".hscroll .kpi", { hasText: "מחזור חדש" }).click();
  await sheet(page).getByLabel("שם המחזור").fill("כפול?");
  await sheet(page).getByLabel("תאריך").fill("2027-01-05");
  const btn = sheet(page).getByRole("button", { name: "פתיחת המחזור" });
  // Extra taps are attempts: once the sheet is closing it no longer takes taps (Batch 8), so they may find nothing.
  await btn.click(); await btn.click({ force: true, timeout: 1500 }).catch(() => {}); await btn.click({ force: true, timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(4500);
  const fx = (await adminState()).fixtures;
  const dup = fx.filter((f) => f.title === "כפול?");
  state("A09 triple-tap on slow network → one round", 1, dup.length);
  const a = await apiAs(W().admin.phone);
  for (const f of dup) await a("DELETE", `/api/admin/matches/${f.id}`, { confirm: true });
  await page.unroute("**/api/admin/matches");
});

test("server error (500) on register: understandable message, swipe resets", async ({ page }) => {
  const p = await freePlayer();
  await login(page, p.phone);
  await page.route("**/register", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Internal Server Error" }) }));
  await swipe(page, ticket(page));
  await page.waitForTimeout(1200);
  const msg = await page.locator(".toasts").innerText().catch(() => "");
  await shot(page, "a09-500");
  const knobReset = await ticket(page).locator(".swipe .label").innerText();
  state("A09 500 → message in Hebrew, swipe back to start", "Hebrew message + swipe label", `${msg.replace(/\s+/g, " ").slice(0, 60)} | ${knobReset}`, /[א-ת]/.test(msg) && /החליקו/.test(knobReset));
  if (!/[א-ת]/.test(msg)) finding({
    id: "N-I02", area: "Resilience", severity: "low", persona: "one-time player",
    title: "Server errors reach the player in raw English",
    steps: ["Server returns 500 on any action (simulated)", "Swipe to register"],
    expected: "'משהו השתבש, נסו שוב' with a retry.",
    actual: `Toast: "${msg.replace(/\s+/g, " ").slice(0, 60)}".`,
    impact: "Confusing in a Hebrew-only app.", fix: "Fallback message in the api() helper for non-Hebrew/5xx errors.", shot: "shots/a09-500.png"
  });
});

test("expired / revoked session: back to login with an explanation", async ({ page }) => {
  await login(page, W().members[4].phone);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("sq:session")); s.token = s.token.slice(0, -6) + "AAAAAA"; localStorage.setItem("sq:session", JSON.stringify(s)); });
  await page.reload();
  await page.waitForTimeout(2500);
  await shot(page, "a09-expired");
  const onLogin = await page.locator("button.big-cta").isVisible().catch(() => false);
  const body = await page.locator("body").innerText();
  const explained = /פג|התחבר שוב|שוב/.test(body);
  state("A09 bad token → login screen", "login + 'התחברו שוב'", `${onLogin ? "login" : "stuck"}${explained ? " + explained" : ""}`, onLogin);
  if (!onLogin || !explained) finding({
    id: "N-I03", area: "Resilience", severity: onLogin ? "low" : "high", persona: "monthly member",
    title: onLogin ? "Expired session drops to login without saying why" : "Expired session leaves the app stuck",
    steps: ["Be logged in", "Session token becomes invalid (secret rotated / expired)", "Reopen the app"],
    expected: "Login screen with 'פג תוקף ההתחברות — התחברו שוב', phone prefilled.",
    actual: onLogin ? "Plain login screen, phone empty." : `Screen shows: ${body.replace(/\s+/g, " ").slice(0, 80)}`,
    impact: "Looks like the app logged them out randomly.", fix: "On 401 keep the phone, show a reason.", shot: "shots/a09-expired.png"
  });
});

test("phone back button: tabs and sheets", async ({ page }) => {
  await login(page, W().members[5].phone);
  await page.locator("nav.dock button", { hasText: "טבלה" }).click();
  await page.waitForTimeout(400);
  await page.locator("nav.dock button", { hasText: "הרכב" }).click();
  await page.waitForTimeout(400);
  const urlBefore = page.url();
  await page.goBack().catch(() => {});
  await page.waitForTimeout(800);
  const stillInApp = page.url().startsWith("http://127.0.0.1:4217/next");
  const current = stillInApp ? (await page.locator("nav.dock button[aria-current=true]").innerText().catch(() => "")).trim() : "left the app";
  state("A09 back after switching tabs returns to the previous tab", "טבלה", current, current === "טבלה");
  if (current !== "טבלה") finding({
    id: "N-I04", area: "Navigation", severity: "medium", persona: "monthly member",
    title: "The phone's back button leaves the app instead of going to the previous tab",
    steps: ["Open בית → טבלה → הרכב", "Press the Android back button"],
    expected: "Back to טבלה (then בית), like other installed apps.",
    actual: `Result: ${current}. Tabs don't create history entries; only sheets do.`,
    impact: "Android users close the app by accident many times a day.", fix: "Push a history entry per tab change (or replace on the first) and handle popstate."
  });
  if (!stillInApp) await page.goto(urlBefore);
});

test("reload with a half-filled form loses it", async ({ page }) => {
  await adminHome(page);
  await page.getByRole("button", { name: "עריכת מחזור" }).click();
  await sheet(page).getByLabel("הודעה לשחקנים (באנר)").fill("טקסט ארוך שהתחלתי לכתוב");
  await page.reload();
  await expect(page.locator("nav.dock")).toBeVisible();
  const sheetBack = await page.locator(".sheet").count();
  coverage("Resilience", "Unsaved form survives reload / app switch", sheetBack ? "passed" : "failed", sheetBack ? "" : "Sheets close and drafts are lost on reload (iOS kills backgrounded PWAs often).");
});
