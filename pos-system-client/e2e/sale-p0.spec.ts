import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '../src/lib/prisma-client';
import { OWNER, CONFLICT, loginUI } from './fixtures/auth';

// Consultas de verificación; Next es el único que escribe, salvo donde una prueba lo diga.
const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());
test.describe.configure({ mode: 'serial' });

async function fillSaleOfProductA(page: Page, amount: string, pickStore = true): Promise<void> {
  await page.goto('/dashboard/sales/new');
  await expect(page.getByRole('heading', { name: 'Crear Nueva Factura' })).toBeVisible();
  if (pickStore) {
    await page.getByRole('combobox', { name: 'Seleccionar tienda' }).click();
    await page.getByRole('option', { name: 'Store Central' }).click();
  }
  // #75: toda venta se atribuye a un vendedor activo.
  await page.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await page.getByRole('option', { name: 'Vendedor Demo' }).click();
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await page.getByRole('listitem', { name: 'Agregar Producto A a la venta' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Cantidad de Producto A' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Monto para Efectivo' }).fill(amount);
}

test('P0 venta: OWNER crea venta de punta a punta; organización y vendedor salen de la sesión', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const admin = await db.user.findFirstOrThrow({ where: { email: OWNER.email, isDeleted: false } });
  const product = await db.product.findFirstOrThrow({ where: { organizationId: org.id, sku: 'SKU001', isDeleted: false } });
  const seller = await db.seller.findFirstOrThrow({ where: { organizationId: org.id, name: 'Vendedor Demo', isDeleted: false } });
  const before = product.currentStock;
  const startedAt = new Date();

  await loginUI(page, OWNER);
  await fillSaleOfProductA(page, String(product.salePrice.toNumber()));
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);

  await expect.poll(async () => (await db.product.findUniqueOrThrow({ where: { id: product.id } })).currentStock).toBe(before - 1);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt }, saleItems: { some: { productId: product.id } } },
    include: { saleItems: true, salePayments: true },
    orderBy: { createdAt: 'desc' },
  });
  expect(sale.userId).toBe(admin.id);
  expect(sale.sellerId).toBe(seller.id);
  expect(sale.status).toBe('PAID');
  expect(sale.total.toNumber()).toBe(product.salePrice.toNumber());
  expect(sale.saleItems).toHaveLength(1);
  expect(sale.salePayments).toHaveLength(1);
  const movement = await db.stockMovement.findFirstOrThrow({ where: { organizationId: org.id, productId: product.id, reference: sale.id, type: 'OUT' } });
  expect(movement.userId).toBe(admin.id);
});

test('P0 venta: sesión A con tienda de B se rechaza y no escribe ventas ni stock', async ({ page }) => {
  const orgA = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const orgB = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org', isDeleted: false } });
  const storeA = await db.store.findFirstOrThrow({ where: { organizationId: orgA.id, name: 'Store Central', isDeleted: false } });
  const storeB = await db.store.findFirstOrThrow({ where: { organizationId: orgB.id, isDeleted: false } });
  const product = await db.product.findFirstOrThrow({ where: { organizationId: orgA.id, sku: 'SKU001', isDeleted: false } });
  const beforeA = await db.sale.count({ where: { organizationId: orgA.id } });
  const beforeB = await db.sale.count({ where: { organizationId: orgB.id } });
  const beforeMovements = await db.stockMovement.count();

  await loginUI(page, OWNER);
  await fillSaleOfProductA(page, String(product.salePrice.toNumber()));
  // Tamper del argumento real de la acción de Next (no mock): tienda de A → tienda de B.
  let tampered = 0;
  await page.route('**/dashboard/sales/new', async (route) => {
    const request = route.request();
    const body = request.postData() ?? '';
    if (request.method() !== 'POST' || !body.includes(storeA.id)) return route.continue();
    tampered++;
    await route.continue({ postData: body.replaceAll(storeA.id, storeB.id) });
  });
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page.getByText('La tienda especificada no existe').first()).toBeVisible();
  expect(tampered).toBe(1);
  expect(await db.sale.count({ where: { organizationId: orgA.id } })).toBe(beforeA);
  expect(await db.sale.count({ where: { organizationId: orgB.id } })).toBe(beforeB);
  expect(await db.stockMovement.count()).toBe(beforeMovements);
  expect((await db.product.findUniqueOrThrow({ where: { id: product.id } })).currentStock).toBe(product.currentStock);
});

test('P0 venta: ADMIN vende al precio del producto sin poder editarlo', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const adminUser = await db.user.findFirstOrThrow({ where: { email: CONFLICT.email, isDeleted: false } });
  const product = await db.product.findFirstOrThrow({ where: { organizationId: org.id, sku: 'SKU001', isDeleted: false } });
  const startedAt = new Date();

  await loginUI(page, CONFLICT);
  await fillSaleOfProductA(page, String(product.salePrice.toNumber()), false);
  await expect(page.getByRole('combobox', { name: 'Seleccionar tienda' })).toHaveText('Store Central');
  await expect(page.getByRole('textbox', { name: 'Precio unitario de Producto A' })).toBeDisabled();
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);

  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, userId: adminUser.id, createdAt: { gte: startedAt } },
    include: { saleItems: true },
  });
  expect(sale.saleItems.map((i) => i.unitPrice.toString())).toEqual([product.salePrice.toString()]);
  expect(sale.total.toString()).toBe(product.salePrice.toString());
});

// #259: money is typed key by key; `fill` would set the whole value at once.
async function retype(page: Page, field: string, text: string): Promise<Locator> {
  const input = page.getByRole('textbox', { name: field });
  await input.selectText();
  await input.pressSequentially(text);
  return input;
}

for (const { title, typed, shown, value } of [
  { title: 'el punto es de miles, no decimal', typed: '25.000', shown: '$25.000', value: 25000 },
  { title: 'la coma abre decimales', typed: '25.000,50', shown: '$25.000,50', value: 25000.5 },
]) {
  test(`P0 venta: en precio y monto de pago ${title}`, async ({ page }) => {
    const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
    const startedAt = new Date();

    await loginUI(page, OWNER);
    await fillSaleOfProductA(page, '0');
    const price = await retype(page, 'Precio unitario de Producto A', typed);
    await expect(price).toHaveValue(shown);
    const amount = await retype(page, 'Monto para Efectivo', typed);
    await expect(amount).toHaveValue(shown);
    await page.getByRole('button', { name: 'Crear Factura' }).click();
    await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);

    const sale = await db.sale.findFirstOrThrow({
      where: { organizationId: org.id, createdAt: { gte: startedAt } },
      include: { saleItems: true, salePayments: true },
    });
    expect(sale.total.toNumber()).toBe(value);
    expect(sale.saleItems.map((i) => i.unitPrice.toNumber())).toEqual([value]);
    expect(sale.salePayments.map((p) => p.amount.toNumber())).toEqual([value]);
  });
}

// #205: these cases arrange data directly and restore it. The seeded OWNER has a
// default store (Central) and an open shift.
async function seededOwnerSetup() {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const owner = await db.user.findFirstOrThrow({ where: { email: OWNER.email, isDeleted: false } });
  const membership = await db.membership.findFirstOrThrow({ where: { organizationId: org.id, userId: owner.id } });
  const shift = await db.cashShift.findFirstOrThrow({
    where: { organizationId: org.id, openedById: owner.id, status: 'OPEN' },
  });
  return { org, owner, membership, shift };
}

for (const { title, keepsDefaultStore } of [
  { title: 'sin tienda asignada', keepsDefaultStore: false },
  { title: 'con tienda asignada en otra', keepsDefaultStore: true },
]) {
  test(`P0 venta: propietario ${title} vende en la tienda de su turno`, async ({ page }) => {
    const { org, membership, shift } = await seededOwnerSetup();
    const north = await db.cashRegister.findFirstOrThrow({
      where: { organizationId: org.id, store: { name: 'Store Sucursal Norte' }, isDeleted: false },
      include: { store: true },
    });
    const product = await db.product.findFirstOrThrow({ where: { organizationId: org.id, sku: 'SKU001', isDeleted: false } });
    const startedAt = new Date();

    try {
      await db.cashShift.update({ where: { id: shift.id }, data: { cashRegisterId: north.id } });
      if (!keepsDefaultStore) {
        await db.membership.update({ where: { id: membership.id }, data: { defaultStoreId: null } });
      }

      await loginUI(page, OWNER);
      await fillSaleOfProductA(page, String(product.salePrice.toNumber()), false);
      await expect(page.getByRole('combobox', { name: 'Seleccionar tienda' })).toHaveText(north.store.name);
      await page.getByRole('button', { name: 'Crear Factura' }).click();
      await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);

      const sale = await db.sale.findFirstOrThrow({
        where: { organizationId: org.id, createdAt: { gte: startedAt } },
      });
      expect(sale.storeId).toBe(north.storeId);
      expect(sale.shiftId).toBe(shift.id);
    } finally {
      await db.cashShift.update({ where: { id: shift.id }, data: { cashRegisterId: shift.cashRegisterId } });
      await db.membership.update({ where: { id: membership.id }, data: { defaultStoreId: membership.defaultStoreId } });
    }
  });
}

test('P0 venta: propietario sin turno abre Nueva venta con su tienda asignada', async ({ page }) => {
  const { owner, shift } = await seededOwnerSetup();
  const otherUser = await db.user.findFirstOrThrow({
    where: { isDeleted: false, openedShifts: { none: { status: 'OPEN' } } },
  });

  try {
    // Hand the shift to another user: the OWNER is left without one.
    await db.cashShift.update({ where: { id: shift.id }, data: { openedById: otherUser.id } });

    await loginUI(page, OWNER);
    await page.goto('/dashboard/sales/new');
    await expect(page.getByText('Abre un turno antes de vender')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Seleccionar tienda' })).toHaveText('Store Central');
  } finally {
    await db.cashShift.update({ where: { id: shift.id }, data: { openedById: owner.id } });
  }
});
