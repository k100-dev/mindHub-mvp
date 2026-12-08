import { expect, test } from "@playwright/test";
test("página inicial encaminha ao login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/entrar\?next=\/app/);
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await expect(page.getByText(/MVP|ambiente de demonstração/i)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
