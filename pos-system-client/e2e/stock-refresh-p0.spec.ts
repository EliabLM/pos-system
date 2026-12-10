import { test, expect, type Browser } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, CONFLICT, OWNER, loginUI, type Credentials } from './fixtures/auth';

// #231: el stock se mantiene al día solo donde se ve. Nadie recarga la página:
// cada prueba cambia el stock desde otro sitio y espera a que la pantalla lo muestre.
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

const setStock = (id: string, currentStock: number) =>
  db.product.update({ where: { id }, data: { currentStock } });

async function openAs(browser: Browser, creds: Credentials) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginUI(page, creds);
  return page;
}

test('P0 dos cajas: la caja 1 vende y la caja 2 ve el stock nuevo en menos de 15 segundos', async ({ browser }) => {
  test.setTimeout(120_000);
  const soda = await newProduct('Gaseosa dos cajas', 5);

  // Caja 2: venta abierta, con el producto en el carrito y a la vista en la búsqueda.
  const second = await openAs(browser, OWNER);
  await second.goto('/dashboard/sales/new');
  await second.getByRole('combobox', { name: 'Seleccionar tienda' }).click();
  await second.getByRole('option', { name: 'Store Central' }).click();
  await second.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await second.getByRole('option', { name: 'Vendedor Demo' }).click();
  const search = second.getByRole('textbox', { name: 'Buscar productos' });
  const result = second.getByRole('listitem', { name: `Agregar ${soda.name} a la venta` });
  await search.fill(soda.name);
  await result.click();
  const quantity = second.getByRole('spinbutton', { name: `Cantidad de ${soda.name}` });
  await quantity.fill('4');
  await search.fill(soda.name);
  await expect(result).toContainText('Stock: 5');
  await expect(second.getByText('Stock disponible: 5')).toBeVisible();

  // Caja 1: vende 3 de las 5.
  const first = await openAs(browser, ADMIN);
  await first.getByRole('button', { name: 'Venta Rápida' }).click();
  const dialog = first.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(soda.name);
  await first.getByRole('option', { name: new RegExp(soda.name) }).click();
  await dialog.getByRole('spinbutton', { name: 'Cantidad de productos' }).fill('3');
  await dialog.getByRole('button', { name: 'Registrar Venta' }).click();
  await expect(dialog).toBeHidden();

  await expect(result).toContainText('Stock: 2', { timeout: 15_000 });
  await expect(second.getByText('Stock disponible: 2')).toBeVisible();
  // El carrito no cambia solo: decide quien vende.
  await expect(quantity).toHaveValue('4');

  // Si cobra igual, responde el servidor: no cobra y dice lo que falta (#328).
  await second.getByRole('textbox', { name: 'Monto para Efectivo' }).fill('8000');
  await second.getByRole('button', { name: 'Crear Factura' }).click();
  const popup = second.getByRole('dialog', { name: 'Falta stock para esta venta' });
  await expect(popup.getByText('Faltan 2 (quedan 2)')).toBeVisible();
  await popup.getByRole('button', { name: 'Rechazar' }).click();
  await expect(quantity).toHaveValue('4');

  await first.context().close();
  await second.context().close();
});

test('P0 venta rápida: el stock del producto elegido se pone al día en menos de 15 segundos', async ({ page }) => {
  const soda = await newProduct('Gaseosa rápida al día', 5);

  await loginUI(page, ADMIN);
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(soda.name);
  await page.getByRole('option', { name: new RegExp(soda.name) }).click();
  await dialog.getByRole('spinbutton', { name: 'Cantidad de productos' }).fill('3');
  await expect(dialog.getByText('Stock bajo. Solo quedan 5 unidades')).toBeVisible();

  await setStock(soda.id, 2);
  await expect(dialog.getByText('Stock bajo. Solo quedan 2 unidades')).toBeVisible({ timeout: 15_000 });

  // #232: pide 3 y quedan 2. La marca avisa; la cantidad no cambia sola.
  const mark = dialog.getByText('Quedan 2', { exact: true });
  const quantity = dialog.getByRole('spinbutton', { name: 'Cantidad de productos' });
  await expect(mark).toBeVisible();
  await expect(quantity).toHaveValue('3');
  await quantity.fill('2');
  await expect(mark).toBeHidden();
  await quantity.fill('3');
  await expect(mark).toBeVisible();

  await dialog.getByRole('button', { name: 'Registrar Venta' }).click();
  await expect(page.getByText(`Solo quedan 2 de ${soda.name}; ajustamos la cantidad`)).toBeVisible();
});

test('P0 marca ámbar: la caja 1 vende y la línea de la caja 2 se marca «Quedan 2» en menos de 15 segundos', async ({ browser }) => {
  test.setTimeout(120_000);
  const soda = await newProduct('Gaseosa marca', 5);

  const second = await openAs(browser, CONFLICT);
  await second.goto('/dashboard/sales/new');
  await second.getByRole('textbox', { name: 'Buscar productos' }).fill(soda.name);
  await second.getByRole('listitem', { name: `Agregar ${soda.name} a la venta` }).click();
  const quantity = second.getByRole('spinbutton', { name: `Cantidad de ${soda.name}` });
  await quantity.fill('4');
  const mark = second.getByText(/^Quedan? \d+$/);
  await expect(mark).toBeHidden();

  const first = await openAs(browser, ADMIN);
  await first.getByRole('button', { name: 'Venta Rápida' }).click();
  const dialog = first.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill(soda.name);
  await first.getByRole('option', { name: new RegExp(soda.name) }).click();
  await dialog.getByRole('spinbutton', { name: 'Cantidad de productos' }).fill('3');
  await dialog.getByRole('button', { name: 'Registrar Venta' }).click();
  await expect(dialog).toBeHidden();

  await expect(mark).toHaveText('Quedan 2', { timeout: 15_000 });
  // La marca no cambia cantidades ni quita líneas: decide quien vende.
  await expect(quantity).toHaveValue('4');

  // Bajar la cantidad la quita.
  await quantity.fill('2');
  await expect(mark).toBeHidden();

  // Vuelve si otra caja se lleva más, y se va si el stock alcanza otra vez.
  // Estos cambios caen justo después de un refresco: esperan el intervalo
  // entero más la petición.
  const nextRefresh = { timeout: 20_000 };
  await setStock(soda.id, 1);
  await expect(mark).toHaveText('Queda 1', nextRefresh);
  await setStock(soda.id, 5);
  await expect(mark).toBeHidden(nextRefresh);
  await expect(quantity).toHaveValue('2');

  await first.context().close();
  await second.context().close();
});

test('P0 inventario: productos, detalle, movimientos y estado de inventario se ponen al día en menos de 30 segundos', async ({ page: products, browser }) => {
  test.setTimeout(120_000);
  // Once productos nuevos: el primero creado queda solo en la segunda página.
  const soda = await newProduct('Gaseosa inventario', 5);
  await db.product.update({ where: { id: soda.id }, data: { minStock: 10 } });
  for (let n = 0; n < 10; n++) await newProduct(`Relleno ${n}`, 1);

  await loginUI(products, OWNER);
  await products.goto('/dashboard/products');
  await products.getByRole('button', { name: 'Siguiente página' }).click();
  const row = products.getByRole('row').filter({ hasText: soda.name });
  await expect(row).toContainText('5 / 10 mín');

  const detail = await openAs(browser, OWNER);
  await detail.goto('/dashboard/products');
  await detail.getByRole('button', { name: 'Siguiente página' }).click();
  await detail.getByRole('row').filter({ hasText: soda.name })
    .getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await detail.getByRole('menuitem', { name: 'Ver detalle' }).click();
  await expect(detail.getByRole('dialog').getByText('5 unidades')).toBeVisible();

  const movements = await openAs(browser, OWNER);
  await movements.goto('/dashboard/movements');
  await expect(movements.getByRole('row').nth(1)).toBeVisible();

  const inventory = await openAs(browser, OWNER);
  await inventory.goto('/dashboard/reports/inventory/stock-status');
  await expect(inventory.getByText(soda.name)).toBeHidden();
  await expect(inventory.getByText('Alertas de Inventario')).toBeVisible();

  const user = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  await db.$transaction([
    db.product.update({ where: { id: soda.id }, data: { currentStock: 0 } }),
    db.stockMovement.create({
      data: {
        organizationId: soda.organizationId,
        productId: soda.id,
        userId: user.id,
        type: 'OUT',
        quantity: 5,
        previousStock: 5,
        newStock: 0,
        reason: 'Salida desde otra caja',
      },
    }),
  ]);

  const timeout = 30_000;
  await Promise.all([
    // La tabla sigue en la segunda página tras refrescarse.
    expect(row).toContainText('0 / 10 mín', { timeout }),
    expect(detail.getByRole('dialog').getByText('0 unidades')).toBeVisible({ timeout }),
    // La lista detrás del detalle también se refrescó (CSS: el diálogo la oculta a los roles).
    expect(detail.locator('tr', { hasText: soda.name })).toContainText('0 / 10 mín', { timeout }),
    expect(movements.getByRole('row').filter({ hasText: soda.name })).toBeVisible({ timeout }),
    expect(inventory.getByText(soda.name)).toBeVisible({ timeout }),
  ]);
  await expect(products.getByText('Página 2 de')).toBeVisible();
  // Refrescar la lista no cierra el detalle abierto.
  await expect(detail.getByRole('dialog')).toBeVisible();

  // Una búsqueda vuelve a la primera página.
  await products.getByPlaceholder(/buscar/i).fill(soda.name);
  await expect(products.getByText('Página 1 de 1')).toBeVisible();

  for (const page of [detail, movements, inventory]) await page.context().close();
});
