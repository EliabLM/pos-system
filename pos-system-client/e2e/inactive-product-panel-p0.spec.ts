import { test, expect } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

test('P0 venta rápida: el propietario no encuentra un producto inactivo', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  const search = page.getByRole('combobox', { name: 'Buscar producto para filtrar' });
  await search.fill('Producto A');
  await expect(page.getByRole('option', { name: /Producto A/ }).first()).toBeVisible();

  await search.fill('Producto Inactivo');
  await expect(page.getByRole('option', { name: /Producto Inactivo/ })).toHaveCount(0);
});

test('P0 panel: el administrador no ve Ver Reportes y el propietario sí', async ({ page }) => {
  await loginUI(page, ADMIN);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Nueva Venta' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Reportes/ })).toHaveCount(0);

  await page.context().clearCookies();
  await loginUI(page, OWNER);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: /Reportes/ }).first()).toBeVisible();
});
