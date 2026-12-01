import { expect, test } from "@playwright/test";

test("entrada do MVP encaminha ao acesso profissional", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/entrar\?next=(%2F|\/)app/);
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await expect(page.getByLabel("E-mail", { exact: true })).toBeVisible();
});

test("sem banco configurado, perfil público retorna 404 sem inventar uma profissional", async ({ page }) => {
  const response = await page.goto("/p/dra-isadora-bezerra");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: /atendimento com/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /\d{2}:\d{2}/ })).toHaveCount(0);
});

test("rotas privadas fecham sem Supabase ou sessão e preservam next", async ({ page, request }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/entrar\?next=(%2F|\/)app/);
  await page.goto("/hub");
  await expect(page).toHaveURL(/\/entrar\?next=(%2F|\/)hub/);
  await page.goto("/hub/agendar?date=2026-12-05");
  await expect(page).toHaveURL(/\/entrar\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/hub/agendar?date=2026-12-05");
  await page.goto("/p/dra-isadora-bezerra/horarios");
  await expect(page).toHaveURL(/\/entrar\?next=/);
  const slots = await request.get("/api/public/psychologists/dra-isadora-bezerra/slots");
  expect(slots.status()).toBe(401);
});

test("cadastro profissional e painel acadêmico não são públicos", async ({ request }) => {
  expect((await request.get("/cadastro/psicologa")).status()).toBe(404);
  expect((await request.get("/projeto")).status()).toBe(404);
  expect((await request.post("/api/auth/psychologists/register", { data: {} })).status()).toBe(404);
});

test("cadastro de paciente e recuperação têm os campos necessários", async ({ page }) => {
  await page.goto("/cadastro/paciente");
  await expect(page.getByLabel(/nome completo/i)).toBeVisible();
  await expect(page.getByLabel(/^e-mail$/i)).toBeVisible();
  await expect(page.getByLabel(/^telefone$/i)).toBeVisible();
  await page.goto("/auth/atualizar-senha");
  await expect(page.getByLabel(/^nova senha$/i)).toBeVisible();
  await expect(page.getByLabel(/^confirmar senha$/i)).toBeVisible();
});

test("layout não cria rolagem horizontal, inclusive com texto ampliado", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
