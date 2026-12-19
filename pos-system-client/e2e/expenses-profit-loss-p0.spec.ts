import { expect, test, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { EXPENSE_CATEGORIES, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });
const amountOf = async (page: Page, testId: string): Promise<number> => {
  const text = (await page.getByTestId(testId).textContent()) ?? '';
  return Number(text.replace(/[^\d-]/g, ''));
};

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
});

test.afterAll(async () => {
  if (business) await removeReportsBusiness(db, business);
  await db.$disconnect();
});

test('P0 — un gasto de hoy baja la ganancia neta de Pérdidas y ganancias en su monto', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);
  await page.goto('/dashboard/reports/financial/profit-loss');
  const netProfit = page.getByTestId('profit-loss-net-profit');
  await expect(netProfit).toBeVisible();
  await expect(page.getByTestId('profit-loss-expenses')).toHaveText(money.format(7_500_000));
  const before = await amountOf(page, 'profit-loss-net-profit');
  await expect(page.getByText('No registrados en el sistema')).toHaveCount(0);

  await page.getByRole('link', { name: 'Ver gastos' }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/expenses\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
  await page.getByRole('button', { name: 'Registrar gasto' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar gasto' });
  await dialog.getByLabel('Monto').fill('45000');
  await dialog.getByRole('combobox', { name: 'Categoría' }).click();
  await page.getByRole('option', { name: EXPENSE_CATEGORIES[2] }).click();
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await dialog.getByRole('button', { name: 'Registrar gasto' }).click();
  await expect(dialog).toBeHidden();

  await page.goto('/dashboard/reports/financial/profit-loss');
  await expect(page.getByTestId('profit-loss-expenses')).toHaveText(money.format(7_545_000));
  expect(await amountOf(page, 'profit-loss-net-profit')).toBe(before - 45_000);
  const categories = page.getByRole('list', { name: 'Gastos de operación por categoría' });
  await expect(categories.getByRole('listitem').filter({ hasText: EXPENSE_CATEGORIES[2] })).toContainText(
    money.format(1_545_000),
  );
});
