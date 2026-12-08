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

test('P0 venta rápida: precio, subtotal, IVA y total salen en pesos colombianos', async ({ page }) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const product = await db.product.create({
    data: {
      organizationId: organization.id,
      name: `Café formato E2E ${Date.now()}`,
      costPrice: 1000,
      salePrice: 20000,
      currentStock: 5,
    },
  });

  try {
    await loginUI(page, ADMIN);
    await page.getByRole('button', { name: 'Venta Rápida' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(product.name);
    await page.getByRole('option', { name: new RegExp(product.name) }).click();
    await dialog.getByRole('spinbutton', { name: 'Cantidad de productos' }).fill('2');

    await expect(dialog.getByRole('textbox', { name: 'Precio unitario del producto' })).toHaveValue('$ 20.000');
    const row = (label: string) => dialog.getByText(label, { exact: true }).locator('..');
    await expect(row('Subtotal:')).toHaveText('Subtotal:$ 40.000');
    await expect(row('IVA (0%):')).toHaveText('IVA (0%):$ 0');
    await expect(row('Total:')).toContainText('$ 40.000');
  } finally {
    await db.product.update({ where: { id: product.id }, data: { isDeleted: true, deletedAt: new Date() } });
  }
});

test('P0 venta rápida: el punto que teclea el propietario en el precio es de miles, no decimal', async ({ page }) => {
  await loginUI(page, OWNER);
  await openQuickSaleOfProductA(page);
  const price = page.getByRole('textbox', { name: 'Precio unitario del producto' });
  await price.selectText();
  await price.pressSequentially('25.000');
  await expect(price).toHaveValue('$ 25.000');
});

test('P0 venta rápida: a 390 px el diálogo cabe en la pantalla, con total y X del producto visibles', async ({ page }) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const admin = await db.user.findFirstOrThrow({ where: { email: ADMIN.email, isDeleted: false } });
  const seller = await db.seller.findFirstOrThrow({
    where: { organizationId: organization.id, userId: admin.id, isDeleted: false },
  });
  // Long names are the worst case: neither may widen the dialog.
  const product = await db.product.create({
    data: {
      organizationId: organization.id,
      name: `Aguardiente antioqueño tapa azul sin azúcar E2E ${Date.now()}`,
      costPrice: 1000,
      salePrice: 2500000,
      currentStock: 5,
    },
  });

  try {
    await db.seller.update({ where: { id: seller.id }, data: { name: 'María Fernanda Rodríguez Castellanos' } });
    // The login fixture waits for the desktop sidebar: narrow the screen afterwards.
    await loginUI(page, ADMIN);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Mostrar u ocultar el menú lateral' }).click();
    await page.getByRole('button', { name: 'Venta Rápida' }).click();
    const dialog = page.getByRole('dialog', { name: 'Venta Rápida' });
    await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(product.name);
    await page.getByRole('option', { name: new RegExp(product.name) }).click();
    await dialog.getByRole('spinbutton', { name: 'Cantidad de productos' }).fill('2');
    // The chip may open with the shift's last seller: pick the long one.
    await dialog.getByRole('button', { name: /^Vendedor:/ }).click();
    await page.getByRole('menuitem', { name: /María Fernanda/ }).click();
    await expect(dialog.getByRole('button', { name: /^Vendedor: María Fernanda/ })).toBeVisible();

    const total = dialog.getByText('Total:', { exact: true }).locator('..').getByText('$ 5.000.000');
    await expect(total).toBeVisible();
    expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    await total.scrollIntoViewIfNeeded();
    await expect(total).toBeInViewport({ ratio: 1 });
    const clear = dialog.getByRole('button', { name: 'Limpiar selección de producto' });
    await clear.scrollIntoViewIfNeeded();
    await expect(clear).toBeInViewport({ ratio: 1 });
  } finally {
    await db.seller.update({ where: { id: seller.id }, data: { name: seller.name } });
    await db.product.update({ where: { id: product.id }, data: { isDeleted: true, deletedAt: new Date() } });
  }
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
