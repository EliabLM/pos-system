import { expect, test, type Locator } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { businessDayKey } from '@pos/core/business-day';
import { loginUI } from './fixtures/auth';
import { PRODUCTS, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
let purchaseId = '';
const SUPPLIER = 'Distribuidora La Sabana de Recepción';
const pesos = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  const supplier = await db.supplier.create({ data: { organizationId, name: SUPPLIER } });
  const product = await db.product.findFirstOrThrow({ where: { organizationId, name: PRODUCTS[0] } });
  const cash = await db.paymentMethod.findFirstOrThrow({ where: { organizationId, name: 'Efectivo' } });
  const purchase = await db.purchase.create({
    data: { organizationId, supplierId: supplier.id, purchaseNumber: `REC-${Date.now()}`, total: 511_200, status: 'PENDING' },
  });
  purchaseId = purchase.id;
  await db.purchaseItem.create({
    data: { organizationId, purchaseId, productId: product.id, quantity: 2, unitPrice: 255_600, subtotal: 511_200 },
  });
  await db.supplierPayment.create({
    data: {
      organizationId,
      supplierId: supplier.id,
      purchaseId,
      paymentDate: new Date(`${businessDayKey(new Date())}T00:00:00.000Z`),
      amount: 200_000,
      paymentMethodId: cash.id,
      createdById: business.userId,
    },
  });
});

test.afterAll(async () => {
  if (business) {
    const where = { organizationId: business.organizationId };
    await db.supplierPayment.deleteMany({ where });
    await db.stockMovement.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.supplier.deleteMany({ where });
    await removeReportsBusiness(db, business);
  }
  await db.$disconnect();
});

async function typeMoney(input: Locator, typed: string): Promise<void> {
  await input.click();
  await input.press('ControlOrMeta+a');
  await input.press('Backspace');
  await input.pressSequentially(typed);
}

test('P0 — recibir una compra debiendo, con pago inicial y plan, deja el saldo y las cuotas', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.goto(`/dashboard/purchases/${purchaseId}`);
  await page.getByRole('button', { name: 'Recibir', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Recibir Compra' });
  await expect(pesos(await dialog.getByTestId('receive-balance').textContent())).toContain('Falta por pagar $ 311.200');

  await dialog.getByRole('radio', { name: /Queda debiendo/ }).click();
  await dialog.getByRole('button', { name: 'Agregar pago inicial' }).click();
  await typeMoney(dialog.getByLabel('Monto'), '400.000');
  await dialog.getByRole('button', { name: 'Confirmar Recepción' }).click();
  await expect(dialog.getByText(/No puede pasar de lo que falta: \$\s311\.200\./)).toBeVisible();

  await typeMoney(dialog.getByLabel('Monto'), '111.200');
  await dialog.getByLabel('Plan de pagos').check();
  await typeMoney(dialog.getByLabel(/Valor de la cuota/), '100.000');
  await dialog.getByLabel(/Primera fecha/).fill('2027-12-31');
  await expect(dialog.getByTestId('receive-summary')).toContainText(/Quedas debiendo \$\s200\.000 en 2 cuotas/);
  await dialog.getByRole('button', { name: 'Confirmar Recepción' }).click();

  await expect(dialog).toBeHidden();
  await expect.poll(async () => pesos(await page.getByTestId('purchase-balance').textContent())).toBe('$ 200.000');

  const purchase = await db.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
  expect(purchase.status).toBe('RECEIVED');
  expect(purchase.planFrequency).toBe('WEEKLY');
  expect(purchase.planInstallment?.toNumber()).toBe(100_000);
  const payments = await db.supplierPayment.findMany({ where: { purchaseId, isDeleted: false }, orderBy: { amount: 'asc' } });
  expect(payments.map((payment) => payment.amount.toNumber())).toEqual([111_200, 200_000]);
  expect(await db.cashMovement.count({ where: { organizationId: business.organizationId } })).toBe(0);
});
