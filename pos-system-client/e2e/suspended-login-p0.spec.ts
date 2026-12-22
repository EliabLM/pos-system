import { test, expect, type Page } from '@playwright/test';
import { LOCK, OWNER, loginUI, ownClientIp } from './fixtures/auth';

const SUSPENDED = 'Su cuenta ha sido desactivada. Por favor contacte a soporte';

const rowOf = (page: Page, text: string) => page.locator('tr').filter({ hasText: text });

async function toggleUser(page: Page, action: 'Desactivar' | 'Activar'): Promise<void> {
  await page.goto('/dashboard/users');
  await page.getByRole('button', { name: /mostrar u ocultar filtros/i }).click();
  await page.getByLabel('Buscar').fill(LOCK.email);
  const row = rowOf(page, LOCK.email);
  await expect(row).toBeVisible();
  await row.locator('button[aria-label="Abrir menú de acciones"]').click();
  await page.getByRole('menuitem', { name: action }).click();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await expect(row.getByText(action === 'Desactivar' ? 'Inactivo' : 'Activo', { exact: true })).toBeVisible({ timeout: 30_000 });
}

async function signIn(page: Page, password: string): Promise<void> {
  await ownClientIp(page);
  await page.goto('/auth/login');
  await page.getByLabel(/correo electrónico/i).fill(LOCK.email);
  await page.getByLabel(/^contraseña$/i).fill(password);
  await page.getByRole('button', { name: /iniciar sesión/i }).click();
}

test('P0 — un administrador desactivado que entra con su clave correcta ve el motivo, y con una clave incorrecta el aviso no cambia', async ({ browser }) => {
  test.setTimeout(180_000);
  const ownerPage = await (await browser.newContext()).newPage();
  await loginUI(ownerPage, OWNER);
  await toggleUser(ownerPage, 'Desactivar');

  try {
    const adminPage = await (await browser.newContext()).newPage();

    await signIn(adminPage, 'Clave-equivocada-1');
    await expect(adminPage.getByText('Correo electrónico o contraseña inválidos').first()).toBeVisible({ timeout: 20_000 });
    await expect(adminPage.getByRole('alert').filter({ hasText: SUSPENDED })).toHaveCount(0);

    await signIn(adminPage, LOCK.password);
    await expect(adminPage.getByRole('alert').filter({ hasText: SUSPENDED })).toBeVisible({ timeout: 20_000 });
    await expect(adminPage).toHaveURL(/\/auth\/login/);
  } finally {
    await toggleUser(ownerPage, 'Activar');
  }
});
