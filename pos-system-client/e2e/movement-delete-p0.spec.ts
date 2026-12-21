import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const productIds: string[] = [];
test.afterAll(async () => {
  await db.product.updateMany({ where: { id: { in: productIds } }, data: { isDeleted: true, deletedAt: new Date() } });
  await db.$disconnect();
});

async function productWithEntry(label: string) {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const user = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const product = await db.product.create({
    data: { organizationId: organization.id, name: `${label} ${Date.now()}`, costPrice: 1000, salePrice: 2000, currentStock: 8 },
  });
  productIds.push(product.id);
  const addEntry = (previousStock: number, quantity: number) =>
    db.stockMovement.create({
      data: {
        organizationId: organization.id, productId: product.id, userId: user.id,
        type: 'IN', quantity, previousStock, newStock: previousStock + quantity, reason: 'Carga de prueba',
      },
    });
  const movement = await addEntry(5, 3);
  return { product, movement, addEntry };
}

async function openDetail(page: Page, productName: string) {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/movements');
  const row = page.getByRole('row').filter({ hasText: productName });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await page.getByRole('menuitem', { name: 'Ver Detalles' }).click();
  return { row, dialog: page.getByRole('dialog') };
}

const stockOf = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).currentStock;

test('P0 movimientos: el propietario borra el último movimiento y el stock vuelve', async ({ page }) => {
  const { product, movement } = await productWithEntry('Arroz para borrar');
  const { row, dialog } = await openDetail(page, product.name);

  await dialog.getByRole('button', { name: 'Borrar movimiento' }).click();
  await expect(dialog.getByText('El stock vuelve a 5 unidades.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sí, borrar' }).click();

  await expect(page.getByText('Movimiento borrado')).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await stockOf(product.id)).toBe(5);
  expect(
    await db.auditLog.count({
      where: { targetId: movement.id, metadata: { path: ['event'], equals: 'stock_movement.deleted' } },
    })
  ).toBe(1);
});

test('P0 movimientos: si dejó de ser el último mientras se miraba, sale la regla y nada cambia', async ({ page }) => {
  const { product, addEntry } = await productWithEntry('Azúcar que cambia');
  const { dialog } = await openDetail(page, product.name);
  await dialog.getByRole('button', { name: 'Borrar movimiento' }).click();

  await addEntry(8, 1);
  await db.product.update({ where: { id: product.id }, data: { currentStock: 9 } });
  await dialog.getByRole('button', { name: 'Sí, borrar' }).click();

  await expect(dialog.getByRole('alert')).toContainText('No se pudo borrar el movimiento. Solo se puede eliminar el último');
  await expect(dialog.getByRole('button', { name: 'Sí, borrar' })).toHaveCount(0);
  expect(await stockOf(product.id)).toBe(9);
  expect(await db.stockMovement.count({ where: { productId: product.id } })).toBe(2);
});

for (const [screen, viewport] of [
  ['celular', { width: 390, height: 844 }],
  ['laptop', { width: 1366, height: 768 }],
] as const) {
  test(`P0 movimientos: en ${screen} la X del detalle no toca la insignia del tipo`, async ({ page }) => {
    const { product } = await productWithEntry(`Café del detalle ${screen}`);
    const { dialog } = await openDetail(page, product.name);
    await page.setViewportSize(viewport);
    await expect(dialog.getByText('Cambio de Stock')).toBeVisible();

    const gap = () =>
      dialog.evaluate((node) => {
        const badge = node.querySelector('[data-slot="dialog-header"] [data-slot="badge"]');
        const close = node.querySelector(':scope > [data-slot="dialog-close"]');
        if (!badge || !close) return null;
        const a = badge.getBoundingClientRect();
        const b = close.getBoundingClientRect();
        return Math.max(b.left - a.right, a.left - b.right, a.top - b.bottom, b.top - a.bottom);
      });
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
  });
}
