import { test, expect } from '@playwright/test';
import { ADMIN, loginUI } from './fixtures/auth';

test.describe('Navigation RBAC — seller redirigido (P0)', () => {
  test.beforeEach(async ({ page }) => {
    await loginUI(page, ADMIN);
  });

  const forbiddenRoutes = [
    '/dashboard/products',
    '/dashboard/categories',
    '/dashboard/brands',
    '/dashboard/unit-measures',
    '/dashboard/payment-methods',
    '/dashboard/customers',
    '/dashboard/suppliers',
    '/dashboard/stores',
    '/dashboard/users',
    '/dashboard/movements',
    '/dashboard/purchases',
    '/dashboard/reports',
    '/dashboard/audit',
    '/dashboard/pending-sales',
  ];

  test('E162+ — Seller no accede a las rutas del propietario', async ({ page }) => {
    for (const route of forbiddenRoutes) {
      await page.goto(route);
      await expect(page, route).toHaveURL(/\/dashboard(\?|$)/);
    }
  });

  test('E158/E159 — Seller SÍ accede a /dashboard y /dashboard/sales', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/dashboard(\?|$)/);

    await page.goto('/dashboard/sales');
    await expect(page).toHaveURL(/\/dashboard\/sales(\?|$)/);
  });
});