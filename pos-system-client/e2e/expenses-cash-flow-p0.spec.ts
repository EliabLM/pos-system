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

test('P0 — un gasto y un pago a proveedor de hoy aparecen en las salidas de Entradas y salidas de dinero y bajan el neto', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);
  await page.goto('/dashboard/reports/financial/cash-flow');
  const outflows = page.getByTestId('cash-flow-outflows');
  await expect(outflows).toHaveText(money.format(7_500_000));
  const netBefore = await amountOf(page, 'cash-flow-net');
  const methods = page.getByRole('list', { name: 'Salidas por medio de pago' });
  await expect(methods.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('no están implementadas')).toHaveCount(0);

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

  await page.goto('/dashboard/reports/financial/cash-flow');
  await expect(page.getByTestId('cash-flow-outflows')).toHaveText(money.format(7_545_000));
  expect(await amountOf(page, 'cash-flow-net')).toBe(netBefore - 45_000);
  await expect(methods.getByRole('listitem').filter({ hasText: 'Efectivo' })).toContainText(money.format(45_000));

  const cash = await db.paymentMethod.findFirstOrThrow({
    where: { organizationId: business.organizationId, name: 'Efectivo' },
  });
  const supplier = await db.supplier.create({ data: { organizationId: business.organizationId, name: 'Calzado Andino' } });
  const purchase = await db.purchase.create({
    data: {
      organizationId: business.organizationId,
      supplierId: supplier.id,
      purchaseNumber: 'E2E-ESD-1',
      total: 500_000,
      status: 'RECEIVED',
    },
  });
  await db.supplierPayment.create({
    data: {
      organizationId: business.organizationId,
      supplierId: supplier.id,
      purchaseId: purchase.id,
      paymentDate: new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())}T00:00:00.000Z`),
      amount: 120_000,
      paymentMethodId: cash.id,
      createdById: business.userId,
    },
  });

  await page.goto('/dashboard/reports/financial/cash-flow');
  await expect(page.getByTestId('cash-flow-expenses')).toHaveText(money.format(7_545_000));
  await expect(page.getByTestId('cash-flow-supplier-payments')).toHaveText(money.format(120_000));
  await expect(page.getByTestId('cash-flow-outflows')).toHaveText(money.format(7_665_000));
  expect(await amountOf(page, 'cash-flow-net')).toBe(netBefore - 45_000 - 120_000);
  await expect(page.getByText('Flujo de caja', { exact: false })).toHaveCount(0);
});
