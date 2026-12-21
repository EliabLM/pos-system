import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const stamp = Date.now();
const productIds: string[] = [];

test.beforeAll(async () => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const user = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const product = await db.product.create({
    data: { organizationId: organization.id, name: `Panela paginada ${stamp}`, costPrice: 1000, salePrice: 2000, currentStock: 60 },
  });
  productIds.push(product.id);
  const at = (reason: string, createdAt: string) => ({
    organizationId: organization.id, productId: product.id, userId: user.id,
    type: 'IN' as const, quantity: 1, previousStock: 59, newStock: 60,
    reason: `${reason} ${stamp}`, createdAt: new Date(createdAt),
  });
  await db.stockMovement.createMany({
    data: [
      at('primero del dia', '2025-03-15T00:00:00.000-05:00'),
      at('ultimo del dia', '2025-03-15T23:59:59.999-05:00'),
      ...Array.from({ length: 53 }, (_, i) =>
        at('mediodia', `2025-03-15T12:${String(i).padStart(2, '0')}:00.000-05:00`)
      ),
      at('vispera', '2025-03-14T23:59:59.999-05:00'),
      at('manana', '2025-03-16T00:00:00.000-05:00'),
    ],
  });
});

test.afterAll(async () => {
  await db.product.updateMany({ where: { id: { in: productIds } }, data: { isDeleted: true, deletedAt: new Date() } });
  await db.$disconnect();
});

const openFiltered = async (page: Page) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/movements');
  await page.getByRole('button', { name: 'Mostrar u ocultar filtros' }).click();
  await page.getByRole('textbox', { name: 'Buscar' }).fill(String(stamp));
  await expect(page.getByText('57 movimientos', { exact: true })).toBeVisible();
};

for (const timezoneId of ['America/Bogota', 'UTC']) {
  test.describe(`navegador en ${timezoneId}`, () => {
    test.use({ timezoneId });

    test('P0 movimientos: un solo día trae todo ese día de Colombia', async ({ page }) => {
      await openFiltered(page);
      await page.getByLabel('Fecha desde').fill('2025-03-15');
      await page.getByLabel('Fecha hasta').fill('2025-03-15');

      await expect(page.getByText('55 movimientos', { exact: true })).toBeVisible();
      await expect(page.getByText('Página 1 de 6', { exact: true })).toBeVisible();
      await expect(page.getByTitle(`ultimo del dia ${stamp}`)).toHaveCount(0);
    });
  });
}

test('P0 movimientos: se llega a todos, actualizar conserva la página y filtrar vuelve a la primera', async ({ page }) => {
  await openFiltered(page);
  await page.getByRole('button', { name: 'Personalizar columnas' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Razón' }).click();
  await page.keyboard.press('Escape');

  await expect(page.getByText('Página 1 de 6', { exact: true })).toBeVisible();
  await expect(page.getByTitle(`manana ${stamp}`)).toBeVisible();

  await page.getByRole('button', { name: 'Ir a última página' }).click();
  await expect(page.getByText('Página 6 de 6', { exact: true })).toBeVisible();
  await expect(page.getByTitle(`vispera ${stamp}`)).toBeVisible();
  await expect(page.getByTitle(`primero del dia ${stamp}`)).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(8);

  await page.getByRole('button', { name: 'Mostrar u ocultar filtros' }).click();
  await page.getByRole('button', { name: 'Actualizar datos' }).click();
  await expect(page.getByRole('button', { name: 'Actualizar datos' })).toBeEnabled();
  await expect(page.getByText('Página 6 de 6', { exact: true })).toBeVisible();

  await page.getByRole('combobox', { name: 'Filas por página' }).click();
  await page.getByRole('option', { name: '50' }).click();
  await expect(page.getByText('Página 1 de 2', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Siguiente página' }).click();
  await expect(page.getByText('Página 2 de 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar u ocultar filtros' }).click();
  await page.getByLabel('Fecha hasta').fill('2025-03-15');
  await expect(page.getByText('56 movimientos', { exact: true })).toBeVisible();
  await expect(page.getByText('Página 1 de 2', { exact: true })).toBeVisible();
});
