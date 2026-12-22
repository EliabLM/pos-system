import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

test('P0 límite de peticiones: un 429 en /me avisa de la espera y reintenta sin sacar de la sesión', async ({ page }) => {
  test.setTimeout(90_000);
  await loginUI(page, OWNER);

  let busyAnswers = 2;
  await page.route('**/api/v1/me', async (route) => {
    if (busyAnswers > 0) {
      busyAnswers -= 1;
      await route.fulfill({
        status: 429,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'urn:pos-agil:problem:rate-limited',
          title: 'Demasiadas peticiones',
          status: 429,
          detail: 'Espera un momento antes de volver a intentar',
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto('/dashboard');
  await expect(page.getByText('Hay muchas solicitudes, espera un momento...')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/dashboard');

  await expect(page.getByRole('heading', { name: 'Panel' })).toBeVisible({ timeout: 40_000 });
  expect(new URL(page.url()).pathname).toBe('/dashboard');
  expect(busyAnswers).toBe(0);
});
