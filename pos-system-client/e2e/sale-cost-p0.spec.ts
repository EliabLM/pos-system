import { expect, test, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { PRODUCTS, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  const unit = await db.unitMeasure.create({ data: { organizationId, name: 'Unidad', abbreviation: 'und' } });
  await db.product.updateMany({ where: { organizationId }, data: { unitMeasureId: unit.id } });
});

test.afterAll(async () => {
  if (business) await removeReportsBusiness(db, business);
  await db.$disconnect();
});

const profitLoss = async (page: Page) => {
  await page.goto('/dashboard/reports/financial/profit-loss');
  const cogs = page.getByTestId('profit-loss-cogs');
  await expect(cogs).toBeVisible();
  return { cogs: await cogs.textContent(), grossProfit: await page.getByTestId('profit-loss-gross-profit').textContent() };
};

const profitabilityRow = async (page: Page) => {
  await page.goto('/dashboard/reports/financial/profitability');
  const row = page.getByRole('row').filter({ hasText: PRODUCTS[1] }).first();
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

test('P0 — editar el costo de un producto no cambia Pérdidas y ganancias ni la rentabilidad de las ventas hechas', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  const { organizationId } = business;
  await loginUI(page, business.owner);
  const before = await profitLoss(page);
  expect(before.cogs).not.toBe(money.format(0));
  const rowBefore = await profitabilityRow(page);

  await page.goto('/dashboard/products');
  await page.getByPlaceholder(/Buscar/).first().fill(PRODUCTS[1]);
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('row').filter({ hasText: PRODUCTS[1] }).getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Editar producto' }).click();
  const sheet = page.getByRole('dialog');
  await typeMoney(sheet.getByLabel('Costo promedio *'), '1.000');
  await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(sheet).toHaveCount(0);
  const costOf = async () =>
    (await db.product.findFirstOrThrow({ where: { organizationId, name: PRODUCTS[1] } })).costPrice.toNumber();
  await expect.poll(costOf).toBe(1_000);

  expect(await profitLoss(page)).toEqual(before);
  expect(await profitabilityRow(page)).toBe(rowBefore);
});
