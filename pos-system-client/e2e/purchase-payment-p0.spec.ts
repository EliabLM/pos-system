import { expect, test } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { PRODUCTS, createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
let purchaseNumber = '';
const SUPPLIER = 'Distribuidora La Sabana de Pagos';
const NOTE = 'Pago inicial de la caja de 24 pares';

const pesos = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const { organizationId } = business;
  const supplier = await db.supplier.create({ data: { organizationId, name: SUPPLIER } });
  const product = await db.product.findFirstOrThrow({ where: { organizationId, name: PRODUCTS[0] } });
  purchaseNumber = `PAGO-${Date.now()}`;
  const purchase = await db.purchase.create({
    data: {
      organizationId,
      supplierId: supplier.id,
      purchaseNumber,
      total: 3_400_000,
      status: 'RECEIVED',
      receivedDate: new Date(),
    },
  });
  await db.purchaseItem.create({
    data: { organizationId, purchaseId: purchase.id, productId: product.id, quantity: 2, unitPrice: 1_700_000, subtotal: 3_400_000 },
  });
});

test.afterAll(async () => {
  if (business) {
    const where = { organizationId: business.organizationId };
    await db.supplierPayment.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.supplier.deleteMany({ where });
    await removeReportsBusiness(db, business);
  }
  await db.$disconnect();
});

test('P0 — pagar una parte de una compra recibida deja el saldo nuevo en el detalle y en la lista', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);

  await page.goto('/dashboard/purchases');
  await page.getByRole('button', { name: 'Con saldo' }).click();
  const row = page.getByRole('row').filter({ hasText: purchaseNumber });
  await expect(row).toContainText('Con saldo');
  await row.getByRole('link', { name: purchaseNumber }).click();

  await expect(page.getByRole('heading', { name: `Compra ${purchaseNumber}` })).toBeVisible();
  await expect.poll(async () => pesos(await page.getByTestId('purchase-balance').textContent())).toBe('$ 3.400.000');

  await page.getByRole('button', { name: 'Registrar pago' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar pago' });
  await dialog.getByLabel('Monto').fill('9000000');
  await dialog.getByRole('button', { name: 'Guardar pago' }).click();
  await expect(dialog.getByText(/No puede pasar del saldo/)).toBeVisible();

  await dialog.getByLabel('Monto').fill('1000000');
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await dialog.getByLabel('Nota (opcional)').fill(NOTE);
  await dialog.getByRole('button', { name: 'Guardar pago' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Pago registrado\. Saldo: \$\s2\.400\.000\./)).toBeVisible();
  await expect.poll(async () => pesos(await page.getByTestId('purchase-balance').textContent())).toBe('$ 2.400.000');
  await expect(page.getByTestId('supplier-payment').filter({ hasText: NOTE })).toContainText('Efectivo');

  const saved = await db.supplierPayment.findFirstOrThrow({ where: { notes: NOTE } });
  expect(saved.amount.toNumber()).toBe(1_000_000);
  expect(await db.cashMovement.count({ where: { organizationId: business.organizationId } })).toBe(0);
});

test('P0 — corregir y borrar un pago cambia el saldo, y con el único anticipo borrado la compra pendiente se cancela', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  const { organizationId } = business;
  const supplier = await db.supplier.findFirstOrThrow({ where: { organizationId, name: SUPPLIER } });
  const cash = await db.paymentMethod.findFirstOrThrow({ where: { organizationId, name: 'Efectivo' } });
  const received = await db.purchase.findFirstOrThrow({ where: { organizationId, purchaseNumber } });
  const pending = await db.purchase.create({
    data: { organizationId, supplierId: supplier.id, purchaseNumber: `ANT-${Date.now()}`, total: 800_000, status: 'PENDING' },
  });
  await db.supplierPayment.create({
    data: {
      organizationId,
      supplierId: supplier.id,
      purchaseId: pending.id,
      paymentDate: new Date('2026-12-20T00:00:00.000Z'),
      amount: 300_000,
      paymentMethodId: cash.id,
      createdById: business.userId,
    },
  });
  await loginUI(page, business.owner);

  await page.goto(`/dashboard/purchases/${received.id}`);
  await page.getByRole('button', { name: /^Editar pago del/ }).click();
  const edit = page.getByRole('dialog', { name: 'Editar pago' });
  await expect(edit.getByText('Máximo: $ 3.400.000')).toBeVisible();
  await edit.getByLabel('Monto').fill('1500000');
  await edit.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(edit).toBeHidden();
  await expect.poll(async () => pesos(await page.getByTestId('purchase-balance').textContent())).toBe('$ 1.900.000');
  const changed = await db.auditLog.findFirstOrThrow({
    where: { organizationId, metadata: { path: ['event'], equals: 'supplier_payment.updated' } },
  });
  expect(changed.oldValues).toEqual({ amount: 1_000_000 });
  expect(changed.newValues).toEqual({ amount: 1_500_000 });

  await page.getByRole('button', { name: /^Borrar pago del/ }).click();
  const confirm = page.getByRole('dialog', { name: '¿Borrar este pago?' });
  await expect(confirm).toContainText(`El saldo de ${purchaseNumber} vuelve a $ 3.400.000`);
  await confirm.getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect.poll(async () => pesos(await page.getByTestId('purchase-balance').textContent())).toBe('$ 3.400.000');
  expect(await db.supplierPayment.count({ where: { purchaseId: received.id, isDeleted: false } })).toBe(0);
  expect(await db.supplierPayment.count({ where: { purchaseId: received.id, isDeleted: true } })).toBe(1);

  await page.goto(`/dashboard/purchases/${pending.id}`);
  await page.getByRole('button', { name: 'Cancelar compra' }).click();
  await expect(page.getByRole('dialog', { name: 'Todavía no se puede cancelar' })).toBeVisible();
  await page.getByRole('button', { name: 'Entendido' }).click();
  await page.getByRole('button', { name: /^Borrar anticipo del/ }).click();
  await page.getByRole('dialog', { name: '¿Borrar este anticipo?' }).getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect(page.getByText('Todavía no hay anticipos.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar compra' }).click();
  await page.getByRole('button', { name: 'Sí, cancelar' }).click();
  await expect(page.getByText('Cancelada').first()).toBeVisible();
  expect((await db.purchase.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe('CANCELLED');
});
