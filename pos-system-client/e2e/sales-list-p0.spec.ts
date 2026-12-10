import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

/**
 * #370: the sales list reaches every sale without filtering, and on a phone the
 * X of the sale detail does not cover its status.
 */
const db = createPrismaClient();
const PREFIX = `LISTA-${Date.now()}`;
/** More than two server pages of 50. */
const SALES = 110;
const OLDEST = `${PREFIX}-000`;

/** A shift of its own: a closed one takes no sales, and the other specs use theirs. */
let temporary: { userId: string; cashRegisterId: string; shiftId: string };

test.beforeAll(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  // Copies of the seeded sale, all older than any other: the newest stay on top
  // for the specs that run after this one.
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
  temporary = { userId: cashier.id, cashRegisterId: register.id, shiftId: shift.id };
  await db.sale.createMany({
    data: Array.from({ length: SALES }, (_, index) => ({
      organizationId,
      storeId,
      userId,
      sellerId,
      shiftId: shift.id,
      subtotal,
      total,
      saleNumber: `${PREFIX}-${String(index).padStart(3, '0')}`,
      saleDate: new Date(Date.UTC(2020, 0, 1, 12, index)),
    })),
  });
});

test.afterAll(async () => {
  if (temporary) {
    await db.sale.deleteMany({ where: { shiftId: temporary.shiftId } });
    await db.cashShift.delete({ where: { id: temporary.shiftId } });
    await db.cashRegister.delete({ where: { id: temporary.cashRegisterId } });
    await db.user.delete({ where: { id: temporary.userId } });
  }
  await db.$disconnect();
});

test('P0 lista de ventas: con más de 50 ventas se llega a la más vieja sin filtrar', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales');
  const lastPage = page.getByRole('button', { name: 'Ir a última página' });
  const loadMore = page.getByRole('button', { name: 'Cargar más ventas' });
  const oldest = page.getByRole('row').filter({ hasText: OLDEST });

  await expect(loadMore).toBeVisible();
  await lastPage.click();
  await expect(page.getByText('Página 5 de 5')).toBeVisible();
  await expect(oldest).toHaveCount(0);

  // Loading more keeps the user on the page they were reading.
  await loadMore.click();
  await expect(page.getByText('Página 5 de 10')).toBeVisible();

  await loadMore.click();
  await expect(loadMore).toHaveCount(0);
  await lastPage.click();
  await expect(oldest).toBeVisible();

  // A new filter starts again from its first page.
  await page.getByRole('button', { name: 'Mostrar u ocultar filtros' }).click();
  await page.getByLabel('Buscar', { exact: true }).fill(PREFIX);
  await expect(page.getByText('Página 1 de 5')).toBeVisible();
});

test('P0 detalle de venta: en el celular la X no tapa la etiqueta de estado', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales');
  await page.getByRole('button', { name: 'Mostrar u ocultar filtros' }).click();
  await page.getByLabel('Buscar', { exact: true }).fill(OLDEST);
  const row = page.getByRole('row').filter({ hasText: OLDEST });
  await row.getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await page.getByRole('menuitem', { name: 'Ver Detalle' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: OLDEST })).toBeVisible();

  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    // Both boxes in one read: the dialog moves while it adjusts to the new width.
    await expect
      .poll(
        () =>
          dialog.evaluate((element) => {
            const badge = element.querySelector('[data-slot="dialog-header"] [data-slot="badge"]');
            // The X, not the «Cerrar» button of the footer.
            const close = element.querySelector(':scope > [data-slot="dialog-close"]');
            if (!badge || !close) return 'falta la etiqueta o la X';
            const a = badge.getBoundingClientRect();
            const b = close.getBoundingClientRect();
            const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            if (overlap) return 'se montan';
            return a.left >= 0 && b.right <= window.innerWidth ? 'separadas' : 'fuera de la pantalla';
          }),
        { message: `a ${width} px` }
      )
      .toBe('separadas');
  }
});
