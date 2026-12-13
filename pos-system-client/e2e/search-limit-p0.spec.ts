import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const PRODUCT = `Gaseosa de nombre largo E2E ${Date.now()} ${'presentación familiar '.repeat(5)}`.trim();

let productId: string | undefined;

test.beforeAll(async () => {
  const { id: organizationId } = await db.organization.findFirstOrThrow({
    where: { name: 'Pos Demo Org', isDeleted: false },
  });
  const product = await db.product.create({
    data: { organizationId, name: PRODUCT, costPrice: 1000, salePrice: 2000, currentStock: 5 },
  });
  productId = product.id;
});

test.afterAll(async () => {
  await db.product.updateMany({ where: { id: productId }, data: { isDeleted: true, deletedAt: new Date() } });
  await db.$disconnect();
});

test('P0 buscadores: un nombre de más de 100 caracteres se busca con los primeros 100', async ({ page }) => {
  expect(PRODUCT.length).toBeGreaterThan(100);
  await loginUI(page, OWNER);

  await page.goto('/dashboard/products');
  const listSearch = page.getByRole('textbox', { name: 'Buscar productos' });
  await listSearch.fill(PRODUCT);
  await expect(listSearch).toHaveValue(PRODUCT.slice(0, 100));
  await expect(page.getByRole('cell', { name: PRODUCT }).first()).toBeVisible();

  await page.goto('/dashboard/sales/new');
  const saleSearch = page.getByRole('textbox', { name: 'Buscar productos' });
  await saleSearch.fill(PRODUCT);
  await expect(saleSearch).toHaveValue(PRODUCT.slice(0, 100));
  await expect(page.getByRole('listitem', { name: `Agregar ${PRODUCT} a la venta` })).toBeVisible();
});
