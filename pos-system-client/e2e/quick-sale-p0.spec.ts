import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '../src/generated/prisma';
import { ADMIN, loginUI } from './fixtures/auth';

// Read-only verification queries: Next is the only writer during the tests.
const db = new PrismaClient();
test.afterAll(async () => db.$disconnect());
test.describe.configure({ mode: 'serial' });

async function openQuickSaleOfProductA(page: Page): Promise<void> {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill('Producto A');
  await page.getByRole('option', { name: /Producto A/ }).first().click();
  await expect(page.getByText('Resumen de Totales')).toBeVisible();
}

test('P0 venta rápida: se atribuye por defecto al vendedor de quien la registra', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const admin = await db.user.findFirstOrThrow({ where: { email: ADMIN.email, isDeleted: false } });
  const ownSeller = await db.seller.findFirstOrThrow({
    where: { organizationId: org.id, userId: admin.id, isDeleted: false },
  });
  const startedAt = new Date();

  await loginUI(page, ADMIN);
  await openQuickSaleOfProductA(page);
  await expect(page.getByRole('button', { name: `Vendedor: ${ownSeller.name}` })).toBeVisible();
  await page.getByRole('button', { name: 'Registrar Venta' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, userId: admin.id, createdAt: { gte: startedAt }, notes: 'Venta rápida' },
    orderBy: { createdAt: 'desc' },
  });
  expect(sale.sellerId).toBe(ownSeller.id);
});

test('P0 venta rápida: el chip compacto permite atribuirla a otro vendedor', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const admin = await db.user.findFirstOrThrow({ where: { email: ADMIN.email, isDeleted: false } });
  const otherSeller = await db.seller.findFirstOrThrow({
    where: { organizationId: org.id, name: 'Vendedor Demo', isDeleted: false },
  });
  const startedAt = new Date();

  await loginUI(page, ADMIN);
  await openQuickSaleOfProductA(page);
  await page.getByRole('button', { name: /^Vendedor:/ }).click();
  await page.getByRole('menuitem', { name: 'Vendedor Demo' }).click();
  await expect(page.getByRole('button', { name: 'Vendedor: Vendedor Demo' })).toBeVisible();
  await page.getByRole('button', { name: 'Registrar Venta' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, userId: admin.id, createdAt: { gte: startedAt }, notes: 'Venta rápida' },
    orderBy: { createdAt: 'desc' },
  });
  expect(sale.sellerId).toBe(otherSeller.id);
});
