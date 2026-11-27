import { expect, test } from "@playwright/test";

// Smoke: Die App lädt und rendert die Shell (auch wenn sie ohne Login auf /login umleitet).
test("App-Shell lädt", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app-shell")).toBeVisible();
});
