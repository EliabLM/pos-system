import { expect, test } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI, OWNER } from './fixtures/auth';

const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());

test('P0 — el propietario ve su inicio de sesión en la Bitácora', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.getByRole('link', { name: 'Bitácora' }).click();
  await expect(page).toHaveURL(/\/dashboard\/audit$/);
  await expect(page.getByText('Todo lo que pasa en tu negocio')).toBeVisible();

  const row = page.getByTestId('audit-row').filter({ hasText: 'Inicio de sesión' }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
});

test('P0 — el propietario vende, filtra la Bitácora por Ventas y ve el detalle con su venta', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const product = await db.product.create({
    data: { organizationId: org.id, name: `Bitácora E2E ${Date.now()}`, costPrice: 1000, salePrice: 7000, currentStock: 5 },
  });
  const startedAt = new Date();

  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales/new');
  await page.getByRole('combobox', { name: 'Seleccionar tienda' }).click();
  await page.getByRole('option', { name: 'Store Central' }).click();
  await page.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await page.getByRole('option', { name: 'Vendedor Demo' }).click();
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill(product.name);
  await page.getByRole('listitem', { name: `Agregar ${product.name} a la venta` }).click();
  await page.getByRole('textbox', { name: 'Monto para Efectivo' }).fill(String(product.salePrice.toNumber()));
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt } },
    orderBy: { createdAt: 'desc' },
  });

  await page.getByRole('link', { name: 'Bitácora' }).click();
  await page.getByRole('combobox', { name: 'Sobre qué' }).click();
  await page.getByRole('option', { name: 'Ventas' }).click();
  await expect(page).toHaveURL(/theme=SALES/);

  const row = page.getByTestId('audit-row').filter({ hasText: sale.saleNumber }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText('Venta registrada');
  await expect(page.getByTestId('audit-row').filter({ hasText: 'Inicio de sesión' })).toHaveCount(0);

  await row.click();
  const detail = page.getByTestId('audit-detail');
  await expect(detail).toContainText('Venta registrada');
  await expect(detail.getByTestId('audit-change').filter({ hasText: 'Total' })).toBeVisible();
  await detail.getByRole('button', { name: new RegExp(`Ver la venta ${sale.saleNumber}`) }).click();
  await expect(page.getByRole('dialog').filter({ hasText: sale.saleNumber }).first()).toBeVisible();
});
