import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

// #250: el botón «Actualizar» de Movimientos pide la lista que se está viendo.
const db = createPrismaClient();
let productId: string | undefined;
test.afterAll(async () => {
  if (productId) {
    await db.product.update({ where: { id: productId }, data: { isDeleted: true, deletedAt: new Date() } });
  }
  await db.$disconnect();
});

test('P0 movimientos: «Actualizar» respeta los filtros puestos', async ({ page }) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const user = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const stamp = Date.now();
  const product = await db.product.create({
    data: { organizationId: organization.id, name: `Gaseosa filtros ${stamp}`, costPrice: 1000, salePrice: 2000, currentStock: 5 },
  });
  productId = product.id;
  const addMovement = (reason: string) =>
    db.stockMovement.create({
      data: {
        organizationId: organization.id, productId: product.id, userId: user.id,
        type: 'IN', quantity: 1, previousStock: 5, newStock: 6, reason,
      },
    });
  await addMovement(`filtrado ${stamp}`);
  await addMovement(`otro ${stamp}`);

  await loginUI(page, OWNER);
  await page.goto('/dashboard/movements');
  const rows = page.getByRole('row').filter({ hasText: product.name });
  await expect(rows).toHaveCount(2);

  const filtersButton = page.getByRole('button', { name: 'Mostrar u ocultar filtros' });
  await filtersButton.click();
  await page.getByRole('textbox', { name: 'Buscar' }).fill(`filtrado ${stamp}`);
  await expect(rows).toHaveCount(1);
  // El botón solo se ve con el panel cerrado; el filtro sigue puesto.
  await filtersButton.click();

  // La lista se refresca sola cada 30 s: aquí se espera menos, así que lo trae el botón.
  const timeout = 5_000;
  const refresh = page.getByRole('button', { name: 'Actualizar datos' });
  await addMovement(`filtrado ${stamp}`);
  await refresh.click();
  await expect(rows).toHaveCount(2, { timeout });

  // Sin filtros trae la lista completa, como antes.
  await filtersButton.click();
  await page.getByRole('button', { name: 'Limpiar todos los filtros' }).click();
  await filtersButton.click();
  await expect(rows).toHaveCount(3);
  await addMovement(`otro ${stamp}`);
  await refresh.click();
  await expect(rows).toHaveCount(4, { timeout });
});
