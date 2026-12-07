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

// QA en celular: el mensaje se centraba en el ancho de toda la tabla y salía cortado.
for (const { path, toggle, field, message } of [
  { path: '/dashboard/movements', toggle: /filtros/i, field: 'Razón o referencia...', message: 'Sin resultados para la búsqueda' },
  { path: '/dashboard/purchases', toggle: null, field: 'Filtrar por número de compra...', message: 'No se encontraron compras.' },
  { path: '/dashboard/products', toggle: null, field: /buscar por nombre/i, message: 'Sin resultados para la búsqueda' },
]) {
  test(`P0 a 390 px el mensaje de tabla vacía de ${path} se ve completo`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    if (toggle) await page.getByRole('button', { name: toggle }).first().click();
    await page.getByPlaceholder(field).fill('zzzz-sin-coincidencias');

    const text = page.getByText(message);
    await expect(text).toBeAttached();
    // Solo desplazamiento vertical: la tabla se queda sin deslizar de lado.
    await text.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }));
    await page.locator('[data-slot="table-container"]').evaluate((element) => { element.scrollLeft = 0; });
    await expect(text).toBeInViewport({ ratio: 1 });
  });
}
