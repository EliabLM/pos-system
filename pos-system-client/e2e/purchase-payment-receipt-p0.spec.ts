import { expect, test } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { PRODUCTS, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
let purchaseId = '';
const SUPPLIER = 'Distribuidora La Sabana de Soportes';
const NOTE = 'Cuota con recibo firmado';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  const supplier = await db.supplier.create({ data: { organizationId, name: SUPPLIER } });
  const product = await db.product.findFirstOrThrow({ where: { organizationId, name: PRODUCTS[0] } });
  const purchase = await db.purchase.create({
    data: {
      organizationId,
      supplierId: supplier.id,
      purchaseNumber: `SOPORTE-${Date.now()}`,
      total: 3_400_000,
      status: 'RECEIVED',
      receivedDate: new Date(),
    },
  });
  purchaseId = purchase.id;
  await db.purchaseItem.create({
    data: { organizationId, purchaseId, productId: product.id, quantity: 2, unitPrice: 1_700_000, subtotal: 3_400_000 },
  });
});

test.afterAll(async () => {
  if (business) {
    const where = { organizationId: business.organizationId };
    await db.paymentReceiptLink.deleteMany({ where });
    await db.paymentReceipt.deleteMany({ where });
    await db.supplierPayment.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.supplier.deleteMany({ where });
    await removeReportsBusiness(db, business);
  }
  await db.$disconnect();
});

test('P0 — registrar un pago con la foto del recibo y volver a abrirlo para verla', async ({ page, browser }) => {
  test.setTimeout(120_000);
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.goto(`/dashboard/purchases/${purchaseId}`);
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar pago' });
  await dialog.getByLabel('Monto').fill('600000');
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await dialog.getByLabel('Nota (opcional)').fill(NOTE);
  await expect(dialog.getByText('0 de 3')).toBeVisible();
  const file = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });
  await dialog
    .getByTestId('receipt-input')
    .setInputFiles([file('recibo-1.png'), file('recibo-2.png'), file('recibo-3.png'), file('recibo-4.png')]);
  await expect(dialog.getByRole('button', { name: 'Quitar foto 3' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Quitar foto 4' })).toHaveCount(0);
  await expect(dialog.getByTestId('receipt-overflow')).toHaveText('1 foto no entró: un pago lleva máximo 3 fotos.');
  await dialog.getByRole('button', { name: 'Quitar foto 3' }).click();
  await dialog.getByRole('button', { name: 'Quitar foto 2' }).click();
  await expect(dialog.getByRole('button', { name: 'Quitar foto 1' })).toBeVisible();
  await expect(dialog.getByText('1 de 3')).toBeVisible();
  await dialog.getByRole('button', { name: 'Guardar pago' }).click();

  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText(/Pago registrado\. Saldo: \$\s2\.800\.000\./)).toBeVisible();
  const payment = await db.supplierPayment.findFirstOrThrow({ where: { notes: NOTE } });
  expect(payment.amount.toNumber()).toBe(600_000);
  expect(await db.paymentReceiptLink.count({ where: { targetId: payment.id } })).toBe(1);

  await page.reload();
  const row = page.getByTestId('supplier-payment').filter({ hasText: NOTE });
  await row.getByRole('button', { name: /^Ver soporte del pago del .*: 1 foto$/ }).click();
  const receipts = page.getByRole('dialog', { name: 'Soporte del pago', exact: true });
  await expect(receipts).toContainText('Efectivo');
  await expect(receipts.getByText('Toca una foto para verla en grande. Agregar o quitar queda en la Bitácora.')).toBeVisible();
  await receipts.getByRole('button', { name: 'Ver foto 1 del soporte' }).click();

  const viewer = page.getByRole('dialog', { name: 'Soporte del pago · 1 de 1' });
  const photo = viewer.getByRole('img', { name: 'Soporte de pago, foto 1' });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(1);
  const src = (await photo.getAttribute('src')) ?? '';
  expect(src).toMatch(/^\/api\/v1\/payment-receipts\/[0-9a-f-]{36}$/);

  const seen = await page.request.get(src);
  expect(seen.status()).toBe(200);
  expect(seen.headers()['content-type']).toBe('image/webp');
  expect(seen.headers()['cache-control']).toBe('private, no-store');

  const stranger = await browser.newContext();
  const anonymous = await stranger.request.get(new URL(src, page.url()).href);
  expect(anonymous.status()).toBe(401);
  await stranger.close();

  await viewer.getByRole('button', { name: 'Acercar' }).click();
  await expect(viewer.getByText('130 %')).toBeVisible();
});
