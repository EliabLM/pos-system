import { test, expect } from '@playwright/test';
import { OWNER, ADMIN, isSessionCookie, loginUI, logout } from './fixtures/auth';

test.describe('Auth — login smoke (P0)', () => {
  test('E001 — Admin puede iniciar sesión y llega al dashboard', async ({ page }) => {
    await loginUI(page, OWNER);

    await expect(page).toHaveURL(/\/dashboard(\?|$)/);

    const cookies = await page.context().cookies();
    expect(cookies.some((c) => isSessionCookie(c.name) && c.value.length > 0)).toBe(true);
  });

  test('E002 — Seller puede iniciar sesión y llega al dashboard', async ({ page }) => {
    await loginUI(page, ADMIN);
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);

    const cookies = await page.context().cookies();
    expect(cookies.some((c) => isSessionCookie(c.name) && c.value.length > 0)).toBe(true);
  });

  test('E006 — Credenciales inválidas no generan sesión', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByLabel(/correo electrónico/i).fill('nobody@pos.test');
    await page.getByLabel(/^contraseña$/i).fill('Wrong123!');
    await page.getByRole('button', { name: /iniciar sesión/i }).click();

    await expect(page.getByText(/inválidos|incorrectas/i).first()).toBeVisible({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/auth\/login/);

    const cookies = await page.context().cookies();
    expect(cookies.some((c) => isSessionCookie(c.name))).toBe(false);
  });

  test('Logout limpia la sesión', async ({ page }) => {
    await loginUI(page, OWNER);
    await logout(page);

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('P0 — Cerrar sesión revoca la sesión: la cookie anterior ya no entra', async ({ page }) => {
    await loginUI(page, OWNER);
    const before = (await page.context().cookies()).filter((c) => isSessionCookie(c.name));
    expect(before).toHaveLength(1);

    await page.getByRole('button', { name: 'Menú de usuario' }).click();
    await page.getByRole('menuitem', { name: /cerrar sesión/i }).click();
    await expect(page).toHaveURL(/\/auth\/login/);

    await page.context().addCookies(before);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});
