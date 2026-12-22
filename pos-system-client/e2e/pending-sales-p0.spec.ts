import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { CONFLICT, OWNER, TURNO, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const productIds: string[] = [];
test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await db.product.updateMany({
    where: { id: { in: productIds } },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  await db.$disconnect();
});

async function shortProduct(name: string) {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const product = await db.product.create({
    data: {
      organizationId: organization.id,
      name: `${name} ${Date.now()}`,
      costPrice: 1000,
      salePrice: 2000,
      currentStock: 1,
    },
  });
  productIds.push(product.id);
  return product;
}

async function sendForApproval(page: Page, productId: string): Promise<string> {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const seller = await db.seller.findFirstOrThrow({ where: { organizationId: organization.id, isDeleted: false } });
  const cash = await db.paymentMethod.findFirstOrThrow({
    where: { organizationId: organization.id, type: 'CASH', isDeleted: false },
  });
  const response = await page.request.post('/api/v1/pending-sales', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      sellerId: seller.id,
      status: 'PAID',
      items: [{ productId, quantity: 3 }],
      payments: [{ paymentMethodId: cash.id, amount: 6000 }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).id as string;
}

const pendingOf = (id: string) => db.pendingSale.findUniqueOrThrow({ where: { id } });

test('P0 venta sin stock: el administrador retira su solicitud y el propietario aprueba una y rechaza otra', async ({ page }) => {
  const approved = await shortProduct('Gaseosa aprobar E2E');
  const rejected = await shortProduct('Gaseosa rechazar E2E');
  const withdrawn = await shortProduct('Gaseosa retirar E2E');

  await loginUI(page, CONFLICT);
  const approvedId = await sendForApproval(page, approved.id);
  const rejectedId = await sendForApproval(page, rejected.id);
  const withdrawnId = await sendForApproval(page, withdrawn.id);

  await page.goto('/dashboard/sales');
  await page.getByRole('row').filter({ hasText: withdrawn.name }).getByRole('button', { name: 'Ver' }).click();
  await page.getByRole('button', { name: 'Retirar solicitud' }).click();
  await page.getByRole('button', { name: 'Sí, retirar' }).click();
  await expect(page.getByText('Solicitud retirada: la venta quedó cancelada')).toBeVisible();
  expect((await pendingOf(withdrawnId)).status).toBe('CANCELLED');

  await page.context().clearCookies();
  await loginUI(page, OWNER);
  await page.goto('/dashboard/pending-sales');
  const approvedCard = page.locator('[aria-label^="Venta de"]').filter({ hasText: approved.name });
  await expect(page.getByText(withdrawn.name)).toHaveCount(0);
  await approvedCard.getByRole('button', { name: 'Aprobar' }).click();
  await approvedCard.getByRole('button', { name: 'Sí, aprobar' }).click();
  await expect(page.getByText('Venta aprobada y registrada')).toBeVisible();
  const sale = await pendingOf(approvedId);
  expect(sale.status).toBe('APPROVED');
  expect(sale.saleId).not.toBeNull();
  expect(await db.saleItem.count({ where: { saleId: sale.saleId ?? '' } })).toBe(1);

  const rejectedCard = page.locator('[aria-label^="Venta de"]').filter({ hasText: rejected.name });
  await rejectedCard.getByRole('button', { name: 'Rechazar' }).click();
  await rejectedCard.getByRole('button', { name: 'Sí, rechazar' }).click();
  await expect(page.getByText('Venta rechazada', { exact: true })).toBeVisible();
  expect((await pendingOf(rejectedId)).status).toBe('REJECTED');
  expect(await db.saleItem.count({ where: { productId: rejected.id } })).toBe(0);
});

test('P0 venta sin stock: cerrar el turno cancela las ventas pendientes de aprobación y lo avisa', async ({ page }) => {
  const product = await shortProduct('Gaseosa cierre E2E');

  await loginUI(page, TURNO);
  await page.goto('/dashboard/shifts');
  const main = page.getByRole('main');
  const open = main.getByText('Turno abierto', { exact: true });
  const free = main.getByText('Abrir turno').first();
  await expect(open.or(free)).toBeVisible();
  if (!(await open.isVisible())) {
    await page.getByRole('combobox', { name: 'Seleccionar caja' }).click();
    await page.getByRole('option', { name: /Caja turnos/ }).click();
    await page.getByLabel('Base inicial').fill('50000');
    await page.getByRole('button', { name: 'Abrir turno' }).click();
    await expect(open).toBeVisible();
  }
  const pendingId = await sendForApproval(page, product.id);

  await page.getByRole('button', { name: 'Cerrar turno' }).click();
  await page.getByLabel('Efectivo contado').fill('50000');
  await page.getByRole('button', { name: 'Registrar conteo' }).click();
  await expect(page.getByText('Efectivo esperado', { exact: true })).toBeVisible();
  const note = page.getByLabel('Nota del descuadre');
  if (await note.isVisible()) await note.fill('Cierre con pendiente');
  await page.getByRole('button', { name: 'Cerrar turno' }).last().click();

  await expect(page.getByText('Reporte de cierre')).toBeVisible();
  await expect(page.getByText(/Se canceló 1 venta pendiente de aprobación/)).toBeVisible();
  const cancelled = await pendingOf(pendingId);
  expect(cancelled.status).toBe('CANCELLED');
  expect(cancelled.reason).toBe('Turno cerrado sin aprobación');
});
