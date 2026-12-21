import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const PREFIX = `ANULA-${Date.now()}`;

let temporary: { userId: string; cashRegisterId: string; shiftId: string; saleId: string };

test.beforeAll(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const { organizationId, storeId, userId, sellerId, subtotal, total } = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, saleNumber: 'SC-000001', isDeleted: false },
  });
  const cashier = await db.user.create({
    data: { email: `${PREFIX.toLowerCase()}@pos.test`, name: PREFIX, emailVerified: true },
  });
  const register = await db.cashRegister.create({ data: { organizationId, storeId, name: PREFIX } });
  const shift = await db.cashShift.create({
    data: { organizationId, cashRegisterId: register.id, openedById: cashier.id, base: 0 },
  });
  const sale = await db.sale.create({
    data: {
      organizationId,
      storeId,
      userId,
      sellerId,
      shiftId: shift.id,
      subtotal,
      total,
      status: 'PENDING',
      dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      saleNumber: PREFIX,
    },
  });
  temporary = { userId: cashier.id, cashRegisterId: register.id, shiftId: shift.id, saleId: sale.id };
});

test.afterAll(async () => {
  await db.$disconnect();
});

test('P0 anular venta: el diálogo no deja marcarla pagada y solo la anula', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales');
  const row = page.getByRole('row').filter({ hasText: PREFIX });
  await row.getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await expect(page.getByRole('menuitem', { name: 'Editar', exact: true })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Anular venta' }).click();

  const dialog = page.getByRole('dialog', { name: 'Anular venta' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await expect(dialog.getByText('Pagada')).toHaveCount(0);
  await expect(dialog.getByText('Pendiente', { exact: true })).toBeVisible();

  await dialog.getByRole('button', { name: 'Volver' }).click();
  await expect(dialog).toBeHidden();
  expect((await db.sale.findUniqueOrThrow({ where: { id: temporary.saleId } })).status).toBe('PENDING');

  await row.getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await page.getByRole('menuitem', { name: 'Anular venta' }).click();
  const confirm = dialog.getByRole('button', { name: 'Anular venta' });
  const reason = dialog.getByRole('textbox', { name: 'Motivo' });
  await confirm.click();
  await expect(dialog.getByText('Escribe el motivo')).toBeVisible();
  await reason.fill('   ');
  await confirm.click();
  await expect(dialog.getByText('Escribe el motivo')).toBeVisible();
  expect((await db.sale.findUniqueOrThrow({ where: { id: temporary.saleId } })).status).toBe('PENDING');

  await reason.fill('  El cliente desistió  ');
  await confirm.click();
  await expect(page.getByText('Venta anulada exitosamente').first()).toBeVisible();

  await expect
    .poll(async () => (await db.sale.findUniqueOrThrow({ where: { id: temporary.saleId } })).status)
    .toBe('CANCELLED');
  const log = await db.auditLog.findMany({ where: { targetId: temporary.saleId, metadata: { path: ['event'], equals: 'sale.cancelled' } } });
  expect(log).toHaveLength(1);
  expect(log[0].newValues).toMatchObject({ reason: 'El cliente desistió' });
  const { notes } = await db.sale.findUniqueOrThrow({ where: { id: temporary.saleId } });
  expect(notes).toBe('\nCANCELADO: El cliente desistió');
});
