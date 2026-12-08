import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '../src/lib/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

// Verification queries; Next is the only writer except where a test says otherwise.
const db = createPrismaClient();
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

// #180: these cases arrange data directly and restore it. The seeded OWNER has a
// default store (Central) and an open shift; the shift is moved to Norte.
for (const { title, keepsDefaultStore } of [
  { title: 'sin tienda asignada, el selector abre con la tienda del turno', keepsDefaultStore: false },
  { title: 'con tienda asignada, manda la tienda del turno', keepsDefaultStore: true },
]) {
  test(`P0 venta rápida: propietario ${title}`, async ({ page }) => {
    const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
    const owner = await db.user.findFirstOrThrow({ where: { email: OWNER.email, isDeleted: false } });
    const membership = await db.membership.findFirstOrThrow({
      where: { organizationId: org.id, userId: owner.id },
    });
    const shift = await db.cashShift.findFirstOrThrow({
      where: { organizationId: org.id, openedById: owner.id, status: 'OPEN' },
    });
    const north = await db.cashRegister.findFirstOrThrow({
      where: { organizationId: org.id, store: { name: 'Store Sucursal Norte' }, isDeleted: false },
      include: { store: true },
    });

    try {
      await db.cashShift.update({ where: { id: shift.id }, data: { cashRegisterId: north.id } });
      if (!keepsDefaultStore) {
        await db.membership.update({ where: { id: membership.id }, data: { defaultStoreId: null } });
      }

      await loginUI(page, OWNER);
      await page.getByRole('button', { name: 'Venta Rápida' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText(`Turno abierto: ${north.name} · ${north.store.name}`)).toBeVisible();
      if (keepsDefaultStore) {
        await expect(dialog.getByText(north.store.name, { exact: true })).toBeVisible();
      } else {
        const selector = dialog.getByRole('combobox', { name: 'Seleccionar tienda' });
        await expect(selector).toHaveText(north.store.name);
        // Closing and reopening goes back to the shift's store.
        await selector.click();
        await page.getByRole('option', { name: 'Store Central' }).click();
        await expect(selector).toHaveText('Store Central');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await page.getByRole('button', { name: 'Venta Rápida' }).click();
        await expect(selector).toHaveText(north.store.name);
      }
    } finally {
      await db.cashShift.update({ where: { id: shift.id }, data: { cashRegisterId: shift.cashRegisterId } });
      await db.membership.update({
        where: { id: membership.id },
        data: { defaultStoreId: membership.defaultStoreId },
      });
    }
  });
}
