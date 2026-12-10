import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, CONFLICT, OWNER, loginUI } from './fixtures/auth';

// #230: otra caja se lleva unidades mientras la venta está abierta y el cobro se
// rechaza. Al propietario se le ofrece aprobarla (#328), al administrador enviarla
// para aprobación (#326) y su venta rápida ajusta la cantidad.
// Cada prueba usa un producto propio; la «otra caja» es un cambio directo del stock.
const db = createPrismaClient();
const productIds: string[] = [];
test.afterAll(async () => {
  await db.product.updateMany({
    where: { id: { in: productIds } },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  await db.$disconnect();
});

async function newProduct(name: string, currentStock: number) {
  const organization = await db.organization.findFirstOrThrow({
    where: { name: 'Pos Demo Org', isDeleted: false },
  });
  const product = await db.product.create({
    data: {
      organizationId: organization.id,
      name: `${name} ${Date.now()}`,
      costPrice: 1000,
      salePrice: 2000,
      currentStock,
    },
  });
  productIds.push(product.id);
  return product;
}

const stockOf = async (id: string) =>
  (await db.product.findUniqueOrThrow({ where: { id } })).currentStock;
const sellStockElsewhere = (id: string, left: number) =>
  db.product.update({ where: { id }, data: { currentStock: left } });
const soldQuantities = async (productId: string) =>
  (await db.saleItem.findMany({ where: { productId } })).map((item) => item.quantity);

test('P0 stock: al propietario sin stock un popup le dice lo que falta; rechazar vuelve al carrito y aprobar registra la venta', async ({ page }) => {
  const soda = await newProduct('Gaseosa E2E', 5);
  const other = await db.product.findFirstOrThrow({
    where: { organizationId: soda.organizationId, sku: 'SKU001', isDeleted: false },
  });

  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales/new');
  await page.getByRole('combobox', { name: 'Seleccionar tienda' }).click();
  await page.getByRole('option', { name: 'Store Central' }).click();
  await page.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await page.getByRole('option', { name: 'Vendedor Demo' }).click();
  await page.getByRole('combobox', { name: 'Buscar cliente' }).click();
  await page.getByRole('option', { name: /Juan Pérez/ }).click();
  for (const name of [soda.name, other.name]) {
    await page.getByRole('textbox', { name: 'Buscar productos' }).fill(name);
    await page.getByRole('listitem', { name: `Agregar ${name} a la venta` }).click();
  }
  const sodaQuantity = page.getByRole('spinbutton', { name: `Cantidad de ${soda.name}` });
  const charge = page.getByRole('button', { name: 'Crear Factura' });
  await sodaQuantity.fill('4');
  await page.getByRole('textbox', { name: 'Monto para Efectivo' }).fill(String(4 * 2000 + other.salePrice.toNumber()));

  await sellStockElsewhere(soda.id, 2);
  await charge.click();

  const popup = page.getByRole('dialog', { name: 'Falta stock para esta venta' });
  await expect(popup.getByText(soda.name)).toBeVisible();
  await expect(popup.getByText('Faltan 2 (quedan 2)')).toBeVisible();
  await expect(popup.getByText('Se creará una entrada automática de 2 unidades para poder venderlo')).toBeVisible();
  await expect(popup.getByText(other.name)).toBeHidden();

  await popup.getByRole('button', { name: 'Rechazar' }).click();

  // Vuelve al carrito como estaba, sin registrar nada.
  await expect(popup).toBeHidden();
  await expect(sodaQuantity).toHaveValue('4');
  await expect(page.getByRole('combobox', { name: 'Seleccionar vendedor' })).toHaveText('Vendedor Demo');
  await expect(page.getByText('Juan Pérez')).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/sales\/new/);
  expect(await soldQuantities(soda.id)).toEqual([]);
  expect(await stockOf(soda.id)).toBe(2);

  await charge.click();
  await popup.getByRole('button', { name: 'Aprobar' }).click();

  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);
  expect(await soldQuantities(soda.id)).toEqual([4]);
  expect(await stockOf(soda.id)).toBe(0);
  const entries = await db.stockMovement.findMany({ where: { productId: soda.id, type: 'IN' } });
  expect(entries.map((entry) => [entry.quantity, entry.reason])).toEqual([[2, 'Entrada automática por venta sin stock']]);
});

test('P0 stock: el propietario vende un producto agotado desde la venta rápida al aprobar el popup', async ({ page }) => {
  const soda = await newProduct('Gaseosa agotada E2E', 0);

  await loginUI(page, OWNER);
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  const dialog = page.getByRole('dialog', { name: 'Venta Rápida' });
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(soda.name);
  await page.getByRole('option', { name: new RegExp(soda.name) }).click();
  await dialog.getByRole('button', { name: 'Registrar Venta' }).click();

  const popup = page.getByRole('dialog', { name: 'Falta stock para esta venta' });
  await expect(popup.getByText('Se creará una entrada automática de 1 unidad para poder venderlo')).toBeVisible();
  await popup.getByRole('button', { name: 'Aprobar' }).click();

  await expect(dialog).toBeHidden();
  expect(await soldQuantities(soda.id)).toEqual([1]);
  expect(await stockOf(soda.id)).toBe(0);
});

test('P0 stock: al administrador rechazado se le conserva el carrito y envía la venta para aprobación', async ({ page }) => {
  const soda = await newProduct('Gaseosa aprobación E2E', 5);

  await loginUI(page, CONFLICT);
  await page.goto('/dashboard/sales/new');
  await page.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await page.getByRole('option', { name: 'Vendedor Demo' }).click();
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill(soda.name);
  await page.getByRole('listitem', { name: `Agregar ${soda.name} a la venta` }).click();
  const sodaQuantity = page.getByRole('spinbutton', { name: `Cantidad de ${soda.name}` });
  await sodaQuantity.fill('4');
  await page.getByRole('textbox', { name: 'Monto para Efectivo' }).fill(String(4 * 2000));

  await sellStockElsewhere(soda.id, 2);
  await page.getByRole('button', { name: 'Crear Factura' }).click();

  // #326: no se recorta el carrito; se ve lo que falta y se ofrece pedir aprobación.
  await expect(page.getByText('No hay stock suficiente: revisa lo que falta y envía la venta para aprobación')).toBeVisible();
  await expect(sodaQuantity).toHaveValue('4');
  await expect(page.getByText('Faltan 2 (quedan 2)')).toBeVisible();
  await page.getByRole('button', { name: 'Enviar para aprobación' }).click();

  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);
  const pending = await db.pendingSale.findFirstOrThrow({
    where: { items: { some: { productId: soda.id } } },
    include: { items: true },
  });
  expect(pending.status).toBe('PENDING');
  expect(pending.items.map((item) => item.quantity)).toEqual([4]);
  expect(await soldQuantities(soda.id)).toEqual([]);
  expect(await stockOf(soda.id)).toBe(2);
});

test('P0 stock: la venta rápida rechazada baja la cantidad y, si no queda nada, quita el producto', async ({ page }) => {
  const soda = await newProduct('Gaseosa rápida E2E', 5);
  const water = await newProduct('Agua rápida E2E', 5);

  await loginUI(page, ADMIN);
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(soda.name);
  await page.getByRole('option', { name: new RegExp(soda.name) }).click();
  const quantity = dialog.getByRole('spinbutton', { name: 'Cantidad de productos' });
  const charge = dialog.getByRole('button', { name: 'Registrar Venta' });
  await quantity.fill('3');

  await sellStockElsewhere(soda.id, 1);
  await charge.click();

  await expect(page.getByText(`Solo queda 1 de ${soda.name}; ajustamos la cantidad`)).toBeVisible();
  await expect(quantity).toHaveValue('1');
  await expect(dialog.getByText('$ 2.000').first()).toBeVisible();
  expect(await soldQuantities(soda.id)).toEqual([]);

  const store = await dialog.getByText(/^Turno abierto:/).innerText();
  const storeName = store.split(' · ')[1];
  await sellStockElsewhere(soda.id, 0);
  await charge.click();

  await expect(page.getByText(`Ya no queda ${soda.name}; lo quitamos de la venta`)).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' })).toBeVisible();
  await expect(charge).toBeDisabled();
  // #254: el formulario queda limpio y conserva la tienda.
  const validationErrors = dialog.getByText(/es requerid[oa]|debe ser|cantidad mínima|Máximo 2 decimales/);
  await expect(validationErrors).toHaveCount(0);
  await expect(dialog.getByText(storeName, { exact: true })).toBeVisible();
  expect(await soldQuantities(soda.id)).toEqual([]);
  expect(await stockOf(soda.id)).toBe(0);

  // Listo para elegir otro; quitarlo a mano tampoco deja errores.
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(water.name);
  await page.getByRole('option', { name: new RegExp(water.name) }).click();
  await expect(charge).toBeEnabled();
  await dialog.getByRole('button', { name: 'Limpiar selección de producto' }).click();
  await expect(charge).toBeDisabled();
  await expect(validationErrors).toHaveCount(0);
});
