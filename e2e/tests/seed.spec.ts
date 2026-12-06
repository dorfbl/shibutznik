// Seed for the Playwright Test Agents (planner / generator / healer):
// a fresh e2e club is created by e2e/global-setup.js; this logs in as its
// admin so agents start from the admin control screen.
import { test, expect } from "@playwright/test";
import { login, world } from "../helpers.js";

test.describe("seed", () => {
  test("seed", async ({ page }) => {
    await login(page, world().admin.phone);
    await expect(page.locator("nav.dock")).toContainText("ניהול");
  });
});
