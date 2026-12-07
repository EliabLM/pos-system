import { expect, test } from '@playwright/test';
import { loginUI, OWNER } from './fixtures/auth';

/** #27: the owner reads the audit trail; the sign-in it just did is there. */
test('P0 — el propietario ve su inicio de sesión en Auditoría', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.getByRole('link', { name: 'Auditoría' }).click();
  await expect(page).toHaveURL(/\/dashboard\/audit$/);

  const row = page.getByRole('row').filter({ hasText: 'Inicio de sesión' }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
});
