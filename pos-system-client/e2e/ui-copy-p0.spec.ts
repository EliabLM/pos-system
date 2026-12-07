import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

// #216: textos que solo se ven en paneles y menús abiertos en el navegador.
test.beforeEach(async ({ page }) => loginUI(page, OWNER));

test('P0 editar a un propietario muestra su rol', async ({ page }) => {
  await page.goto('/dashboard/users');
  const row = page.getByRole('row').filter({ hasText: OWNER.email });
  await row.getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();

  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Propietario', { exact: true })).toBeVisible();
  await expect(sheet.getByText('Acceso completo al negocio')).toBeVisible();
  await expect(sheet.getByText(/Administrador|Acceso limitado|nuevos usuarios/)).toHaveCount(0);
});

test('P0 el menú Columnas de Compras está en español', async ({ page }) => {
  await page.goto('/dashboard/purchases');
  await page.getByRole('button', { name: 'Columnas' }).click();

  await expect(page.getByRole('menuitemcheckbox')).toHaveText(
    ['Fecha de compra', 'Total', 'Estado', 'Fecha de recepción'],
    { useInnerText: true }
  );
});

test('P0 buscar un producto que no existe no dice que no hay productos', async ({ page }) => {
  await page.goto('/dashboard/products');
  await page.getByPlaceholder(/buscar/i).fill('zzzz-sin-coincidencias');

  await expect(page.getByText('Sin resultados para la búsqueda')).toBeVisible();
  await expect(page.getByText('No hay productos registrados')).toHaveCount(0);
  await expect(page.getByText('Página 1 de 1')).toBeVisible();
});

test('P0 la columna de estado de Productos está en español', async ({ page }) => {
  await page.goto('/dashboard/products');
  await expect(page.getByRole('columnheader', { name: 'Estado' })).toBeVisible();
  await page.getByRole('button', { name: /columnas/i }).click();

  await expect(page.getByRole('menuitemcheckbox')).toHaveText(
    ['Stock', 'Precio', 'Última actualización', 'Estado']
  );
});
