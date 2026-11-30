import { expect, test } from "@playwright/test";
test("entrada antiga encaminha ao login sem rótulos de demonstração", async ({ page }) => {
  await page.goto("/pre-banca");
  await expect(page).toHaveURL(/\/entrar\?next=\/app/);
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await expect(page.getByText(/MVP|pré-banca|ambiente de demonstração/i)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
