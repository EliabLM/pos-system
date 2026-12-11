import { test, expect } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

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

// #410: un administrador no puede quedar sin tienda; un propietario sí.
for (const { who, email, none } of [
  { who: 'administrador', email: ADMIN.email, none: 0 },
  { who: 'propietario', email: OWNER.email, none: 1 },
]) {
  test(`P0 editar a un ${who} ${none ? 'ofrece' : 'no ofrece'} Ninguna en la tienda`, async ({ page }) => {
    await page.goto('/dashboard/users');
    await page.getByRole('row').filter({ hasText: email }).getByRole('button').last().click();
    await page.getByRole('menuitem', { name: 'Editar' }).click();
    await page.getByRole('dialog').getByRole('combobox').click();

    await expect(page.getByRole('option').first()).toBeVisible();
    await expect(page.getByRole('option', { name: 'Ninguna' })).toHaveCount(none);
  });
}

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

// #223: textos fuera de los títulos de columna.
test('P0 los tipos de método de pago se muestran en español', async ({ page }) => {
  await page.goto('/dashboard/payment-methods');
  await expect(page.getByRole('cell', { name: 'Efectivo', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: /^(CASH|CARD|TRANSFER|CREDIT)$/ })).toHaveCount(0);
});

test('P0 el panel y sus controles se nombran en español', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('heading', { name: 'Panel', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Panel', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar tema' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menú de usuario' })).toBeVisible();
});

test('P0 el reporte por método de pago nombra los tipos en español', async ({ page }) => {
  await page.goto('/dashboard/reports/sales/by-payment');
  await expect(page.getByRole('cell', { name: 'Efectivo' }).first()).toBeVisible();
  await expect(page.getByText(/\b(CASH|CARD|TRANSFER|CREDIT)\b/)).toHaveCount(0);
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
