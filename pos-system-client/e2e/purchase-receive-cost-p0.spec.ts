import { expect, test, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { PRODUCTS, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
const SUPPLIER = 'Distribuidora del Costo Promedio';
const PRODUCT = PRODUCTS[1];

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  await db.supplier.create({ data: { organizationId, name: SUPPLIER } });
  await db.product.updateMany({ where: { organizationId, name: PRODUCT }, data: { currentStock: 10, costPrice: 1_000_000 } });
});

test.afterAll(async () => {
  if (business) {
    const where = { organizationId: business.organizationId };
    await db.stockMovement.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.supplier.deleteMany({ where });
    await removeReportsBusiness(db, business);
  }
  await db.$disconnect();
});

const profitabilityRow = async (page: Page) => {
  await page.goto('/dashboard/reports/financial/profitability');
  const row = page.getByRole('row').filter({ hasText: PRODUCT }).first();
  await expect(row).toBeVisible();
  return row.textContent();
};

async function typeMoney(input: Locator, typed: string): Promise<void> {
  await input.click();
  await input.press('ControlOrMeta+a');
  await input.press('Backspace');
  await input.pressSequentially(typed);
  await expect(input).toHaveValue(`$${typed}`);
}

test('P0 — recibir una compra con otro costo deja el costo promedio y no cambia la ganancia de una venta anterior', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  const { organizationId } = business;
  await loginUI(page, business.owner);
  const rowBefore = await profitabilityRow(page);

  await page.goto('/dashboard/purchases/new');
  await page.getByRole('combobox', { name: 'Buscar proveedor' }).fill(SUPPLIER);
  await page.getByRole('option', { name: new RegExp(SUPPLIER) }).click();
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill(PRODUCT);
  await page.getByRole('listitem', { name: `Agregar ${PRODUCT} a la compra` }).click();
  await page.getByRole('spinbutton', { name: `Cantidad de ${PRODUCT}` }).fill('10');
  await typeMoney(page.getByRole('textbox', { name: `Precio unitario de ${PRODUCT}` }), '1.400.000');
  await page.getByRole('button', { name: 'Guardar y Recibir' }).click();
  const receiveDialog = page.getByRole('dialog', { name: 'Recibir Compra' });
  await receiveDialog.getByRole('radio', { name: /Queda debiendo/ }).click();
  await receiveDialog.getByRole('button', { name: 'Confirmar Recepción' }).click();
  await expect(page).toHaveURL(/\/dashboard\/purchases(?:\?|$)/);

  const product = () => db.product.findFirstOrThrow({ where: { organizationId, name: PRODUCT } });
  await expect.poll(async () => (await product()).costPrice.toNumber()).toBe(1_200_000);
  expect((await product()).currentStock).toBe(20);

  await page.goto('/dashboard/products');
  await page.getByPlaceholder(/Buscar/).first().fill(PRODUCT);
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('row').filter({ hasText: PRODUCT }).getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Editar producto' }).click();
  await expect(page.getByRole('dialog').getByLabel('Costo promedio *')).toHaveValue('$1.200.000');

  expect(await profitabilityRow(page)).toBe(rowBefore);
});
