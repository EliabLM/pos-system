import { expect, test } from '@playwright/test';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, loginUI } from './fixtures/auth';
import { createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
const SABANA = 'Distribuidora La Sabana de Cuentas';
const EMPAQUES = 'Empaques del Valle de Cuentas';
const today = businessDayKey(new Date());
const day = (offset: number) => new Date(`${addDaysToBusinessDay(today, offset)}T00:00:00.000Z`);

const pesos = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  const sabana = await db.supplier.create({ data: { organizationId, name: SABANA, taxId: '900.318.442-1' } });
  const empaques = await db.supplier.create({ data: { organizationId, name: EMPAQUES, isActive: false } });
  const purchase = (supplierId: string, number: string, total: number, extra: object = {}) =>
    db.purchase.create({
      data: { organizationId, supplierId, purchaseNumber: number, total, status: 'RECEIVED', receivedDate: new Date(), ...extra },
    });
  await purchase(sabana.id, 'CXP-1', 1_000_000, {
    planFrequency: 'ONCE',
    planFirstDate: day(-3),
  });
  await purchase(sabana.id, 'CXP-2', 500_000, {
    planFrequency: 'ONCE',
    planFirstDate: day(5),
  });
  await purchase(sabana.id, 'CXP-3', 865_000, { paymentsTracked: false });
  await db.purchase.create({
    data: { organizationId, supplierId: sabana.id, purchaseNumber: 'CXP-4', total: 900_000, status: 'PENDING' },
  });
  await purchase(empaques.id, 'CXP-5', 400_000);
});

test.afterAll(async () => {
  if (business) {
    await removeReportsBusiness(db, business);
  }
  await db.$disconnect();
});

test('P0 — el propietario descarga sus cuentas por pagar en Excel', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.getByRole('link', { name: 'Cuentas por pagar', exact: true }).click();
  await expect(page.getByTestId('payable-supplier')).toHaveCount(2);

  const download = page.waitForEvent('download');
  await page.getByTestId('payable-excel').click();
  const file = await download;

  expect(file.suggestedFilename()).toMatch(/^cuentas-por-pagar-\d{2}-[a-z]{3}-\d{4}\.xlsx$/);
  await expect(page.getByText('una fila por compra o saldo inicial con saldo')).toBeVisible();
  await expect(page.getByTestId('payable-excel')).toBeEnabled();
});

test('P0 — el Panel muestra la tarjeta con las cifras de Cuentas por pagar y la abre', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  const card = page.getByTestId('dashboard-accounts-payable');
  await expect(card).toBeVisible();
  await expect.poll(async () => pesos(await card.getByTestId('dashboard-payable-overdue').textContent())).toBe('$ 1.000.000');
  await expect(card).toContainText('1 proveedor');
  expect(pesos(await card.getByTestId('dashboard-payable-upcoming').textContent())).toBe('$ 500.000');
  await expect(card).toContainText('1 cuota');

  await card.getByRole('link', { name: 'Ver cuentas por pagar' }).click();
  await expect(page).toHaveURL(/\/dashboard\/accounts-payable$/);
  await expect.poll(async () => pesos(await page.getByTestId('payable-overdue').textContent())).toBe('$ 1.000.000');
});

test('P0 — el propietario ve lo que debe, abre un proveedor y reparte un pago entre sus compras', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.getByRole('link', { name: 'Cuentas por pagar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cuentas por pagar' })).toBeVisible();
  await expect.poll(async () => pesos(await page.getByTestId('payable-total').textContent())).toBe('$ 1.900.000');
  expect(pesos(await page.getByTestId('payable-overdue').textContent())).toBe('$ 1.000.000');
  expect(pesos(await page.getByTestId('payable-upcoming').textContent())).toBe('$ 500.000');

  const rows = page.getByTestId('payable-supplier');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(SABANA);
  await expect(rows.first()).toContainText('$ 1.500.000');
  await expect(rows.last()).toContainText(EMPAQUES);
  await expect(rows.last()).toContainText('Desactivado');

  await rows.first().click();
  await expect(page.getByRole('heading', { name: SABANA })).toBeVisible();
  await expect.poll(async () => pesos(await page.getByTestId('supplier-balance').textContent())).toBe('$ 1.500.000');
  await expect(page.getByTestId('supplier-debt')).toHaveCount(2);
  await expect(page.getByTestId('supplier-other')).toHaveCount(2);

  await page.getByRole('button', { name: 'Registrar pago' }).click();
  const dialog = page.getByRole('dialog', { name: `Registrar pago a ${SABANA}` });
  await dialog.getByLabel('Monto').fill('1200000');
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  const lines = dialog.getByTestId('split-line');
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toContainText('CXP-1');
  expect(pesos(await lines.first().textContent())).toContain('$ 1.000.000$ 0');
  await expect(lines.last()).toContainText('CXP-2');
  expect(pesos(await lines.last().textContent())).toContain('$ 200.000$ 300.000');
  await dialog.getByRole('button', { name: 'Registrar pago' }).click();
  await expect(page.getByText(/Pago registrado: 2 pagos, uno en cada compra\. Saldo: \$\s300\.000\./)).toBeVisible();
  await expect(page.getByTestId('supplier-payment-line').filter({ hasText: '(repartido)' })).toHaveCount(2);

  await page.getByRole('link', { name: 'Cuentas por pagar', exact: true }).first().click();
  await expect.poll(async () => pesos(await page.getByTestId('payable-total').textContent())).toBe('$ 700.000');
  expect(pesos(await page.getByTestId('payable-overdue').textContent())).toBe('$ 0');
  expect(await db.supplierPayment.count({ where: { organizationId: business.organizationId, isDeleted: false } })).toBe(2);
});

test('P0 — el administrador no ve la entrada y la pantalla lo devuelve al panel', async ({ page }) => {
  await loginUI(page, ADMIN);
  await expect(page.getByRole('link', { name: 'Cuentas por pagar', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('dashboard-accounts-payable')).toHaveCount(0);

  await page.goto('/dashboard/accounts-payable');
  await expect(page).toHaveURL(/\/dashboard$/);
});
