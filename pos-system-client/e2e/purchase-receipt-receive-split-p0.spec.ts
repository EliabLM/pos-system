import { expect, test, type Locator } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { PRODUCTS, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
let pendingId = '';
let supplierId = '';
const RECEIVE_SUPPLIER = 'Distribuidora La Sabana de Recibos';
const SPLIT_SUPPLIER = 'Empaques del Valle de Recibos';
const NOTE = 'Abono repartido con recibo firmado';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  const receiveSupplier = await db.supplier.create({ data: { organizationId, name: RECEIVE_SUPPLIER } });
  const splitSupplier = await db.supplier.create({ data: { organizationId, name: SPLIT_SUPPLIER } });
  supplierId = splitSupplier.id;
  const product = await db.product.findFirstOrThrow({ where: { organizationId, name: PRODUCTS[0] } });
  const pending = await db.purchase.create({
    data: {
      organizationId,
      supplierId: receiveSupplier.id,
      purchaseNumber: `RECIBO-${Date.now()}`,
      total: 400_000,
      status: 'PENDING',
    },
  });
  pendingId = pending.id;
  await db.purchaseItem.create({
    data: { organizationId, purchaseId: pendingId, productId: product.id, quantity: 2, unitPrice: 200_000, subtotal: 400_000 },
  });
  for (const [number, total] of [
    ['REPARTO-1', 1_000_000],
    ['REPARTO-2', 500_000],
  ] as const) {
    await db.purchase.create({
      data: {
        organizationId,
        supplierId,
        purchaseNumber: number,
        total,
        status: 'RECEIVED',
        receivedDate: new Date(),
        planFrequency: 'ONCE',
        planFirstDate: new Date('2026-01-10T00:00:00.000Z'),
      },
    });
  }
});

test.afterAll(async () => {
  if (business) {
    const where = { organizationId: business.organizationId };
    await db.paymentReceiptLink.deleteMany({ where });
    await db.paymentReceipt.deleteMany({ where });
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

test('P0 — recibir una compra con pago inicial lleva la foto del recibo; sin pago el campo no aparece', async ({ page }) => {
  test.setTimeout(120_000);
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.goto(`/dashboard/purchases/${pendingId}`);
  await page.getByRole('button', { name: 'Recibir', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Recibir Compra' });

  await dialog.getByRole('radio', { name: /Queda debiendo/ }).click();
  await expect(dialog.getByText('Soporte de pago')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Agregar pago inicial' }).click();
  await typeMoney(dialog.getByLabel('Monto'), '150.000');
  await expect(dialog.getByText('Soporte de pago')).toBeVisible();
  await expect(dialog.getByText('0 de 3')).toBeVisible();
  await dialog.getByTestId('receipt-input').setInputFiles({ name: 'recibo.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByText('1 de 3')).toBeVisible();
  await dialog.getByRole('button', { name: 'Quitar', exact: true }).click();
  await expect(dialog.getByText('Soporte de pago')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Agregar pago inicial' }).click();
  await typeMoney(dialog.getByLabel('Monto'), '150.000');
  await dialog.getByTestId('receipt-input').setInputFiles({ name: 'recibo.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByRole('button', { name: 'Quitar foto 1' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirmar Recepción' }).click();

  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const payment = await db.supplierPayment.findFirstOrThrow({ where: { purchaseId: pendingId, isDeleted: false } });
  expect(payment.amount.toNumber()).toBe(150_000);
  expect(await db.paymentReceiptLink.count({ where: { targetId: payment.id } })).toBe(1);
});

test('P0 — un pago repartido sube la foto una vez y la ve cada compra', async ({ page }) => {
  test.setTimeout(120_000);
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.goto(`/dashboard/accounts-payable/${supplierId}`);
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  const dialog = page.getByRole('dialog', { name: `Registrar pago a ${SPLIT_SUPPLIER}` });
  await dialog.getByLabel('Monto').fill('1200000');
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await dialog.getByLabel('Nota (opcional)').fill(NOTE);
  await expect(dialog.getByTestId('split-line')).toHaveCount(2);
  await expect(dialog.getByText('Se adjunta una vez y se ve en el pago de cada compra del reparto.')).toBeVisible();
  await dialog.getByTestId('receipt-input').setInputFiles({ name: 'recibo.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByRole('button', { name: 'Quitar foto 1' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Registrar pago' }).click();

  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const payments = await db.supplierPayment.findMany({ where: { notes: NOTE, isDeleted: false } });
  expect(payments).toHaveLength(2);
  const links = await db.paymentReceiptLink.findMany({ where: { targetId: { in: payments.map((payment) => payment.id) } } });
  expect(links).toHaveLength(2);
  expect(new Set(links.map((link) => link.receiptId)).size).toBe(1);
});
