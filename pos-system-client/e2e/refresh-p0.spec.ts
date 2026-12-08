import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '../src/lib/prisma-client';
import { OWNER, CONFLICT, loginUI } from './fixtures/auth';

// #229: las pantallas se ponen al día solas. Dos navegadores, como en un negocio
// real: la caja vende y el propietario lo ve en su panel sin recargar nada.
const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());

const transactionsToday = (page: Page) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: 'Número de transacciones' }) })
    .locator('.text-3xl');

const secondsSinceUpdate = async (page: Page): Promise<number> => {
  const text = await page.getByText(/^Actualizado hace \d+ s$/).innerText();
  return Number(text.match(/\d+/)?.[0]);
};

test('P0 refresco: la venta de la caja aparece en el panel del propietario en menos de 30 segundos', async ({ page: till, browser }) => {
  test.setTimeout(120_000);
  const product = await db.product.findFirstOrThrow({
    where: { organization: { name: 'Pos Demo Org' }, sku: 'SKU001', isDeleted: false },
  });

  const ownerContext = await browser.newContext();
  const dashboard = await ownerContext.newPage();
  await loginUI(dashboard, OWNER);
  await expect(transactionsToday(dashboard)).toHaveText(/^\d+$/);
  const before = Number(await transactionsToday(dashboard).innerText());

  // El indicador avanza solo.
  const first = await secondsSinceUpdate(dashboard);
  await expect.poll(() => secondsSinceUpdate(dashboard)).toBeGreaterThan(first);

  await loginUI(till, CONFLICT);
  await till.goto('/dashboard/sales/new');
  await till.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await till.getByRole('option', { name: 'Vendedor Demo' }).click();
  await till.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await till.getByRole('listitem', { name: 'Agregar Producto A a la venta' }).click();
  await till.getByRole('textbox', { name: 'Monto para Efectivo' }).fill(String(product.salePrice.toNumber()));
  await till.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(till).toHaveURL(/\/dashboard\/sales(?:\?|$)/);

  await expect(transactionsToday(dashboard)).toHaveText(String(before + 1), { timeout: 30_000 });
  await ownerContext.close();
});
