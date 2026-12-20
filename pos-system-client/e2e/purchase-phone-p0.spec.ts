import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const WIDTH = 360;
const STAMP = Date.now();
const SHORT_SUPPLIER = `Proveedor ${String(STAMP).slice(-4)}`;
const LONG_SUPPLIER = `Distribuidora Internacional de Bebidas y Licores del Eje Cafetero ${STAMP}`;
const LONG_PRODUCT = `Aguardiente Antioqueño sin azúcar edición especial caja por doce ${STAMP}`;

let supplierIds: string[] = [];
let productId: string | undefined;

test.beforeAll(async () => {
  const { id: organizationId } = await db.organization.findFirstOrThrow({
    where: { name: 'Pos Demo Org', isDeleted: false },
  });
  const short = await db.supplier.create({ data: { organizationId, name: SHORT_SUPPLIER } });
  const long = await db.supplier.create({
    data: { organizationId, name: LONG_SUPPLIER, email: `compras.y.facturacion.${STAMP}@distribuidora-eje-cafetero.test` },
  });
  supplierIds = [short.id, long.id];
  const product = await db.product.create({
    data: { organizationId, name: LONG_PRODUCT, sku: `AGU-EJE-CAFETERO-${STAMP}`, costPrice: 1250000, salePrice: 1500000 },
  });
  productId = product.id;
});

test.afterAll(async () => {
  await db.product.deleteMany({ where: { id: productId } });
  await db.supplier.deleteMany({ where: { id: { in: supplierIds } } });
  await db.$disconnect();
});

async function openNewPurchase(page: Page): Promise<void> {
  await page.setViewportSize({ width: WIDTH, height: 800 });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/purchases/new');
  await expect(page.getByRole('heading', { name: 'Crear Nueva Orden de Compra' })).toBeVisible();
}

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.locator('form').evaluate((form) => {
    let worst = 0;
    for (let element: Element | null = form; element; element = element.parentElement) {
      worst = Math.max(worst, element.scrollWidth - element.clientWidth);
    }
    return worst;
  });
  expect(overflow, 'píxeles que la página se desplaza de lado').toBe(0);
}

async function expectOnScreen(locator: Locator, what: string): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${what} no está en la pantalla`);
  expect(box.x, `${what}: borde izquierdo`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what}: borde derecho`).toBeLessThanOrEqual(WIDTH);
}

async function chooseSupplier(page: Page, name: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Buscar proveedor' }).fill(name);
  const option = page.getByRole('option', { name });
  await expect(option).toBeVisible();
  await expectOnScreen(option, 'la opción del proveedor');
  await option.click();
}

for (const [length, name] of [
  ['corto', SHORT_SUPPLIER],
  ['largo', LONG_SUPPLIER],
]) {
  test(`P0 nueva compra en el teléfono: un proveedor de nombre ${length} no saca nada de la pantalla`, async ({ page }) => {
    await openNewPurchase(page);
    await chooseSupplier(page, name);

    await expectNoSidewaysScroll(page);
    const chosen = page.locator('[data-slot="badge"]').filter({ hasText: name });
    await expectOnScreen(chosen, 'el proveedor elegido');
    await expectOnScreen(chosen.getByRole('button', { name: 'Limpiar selección de proveedor' }), 'la X');
    const label = chosen.getByText(name, { exact: true });
    const clipped = await label.evaluate((element) => element.scrollWidth > element.clientWidth);
    expect(clipped, 'el nombre se recorta').toBe(length === 'largo');

    const create = page.getByRole('button', { name: 'Crear Proveedor', exact: true });
    await expectOnScreen(create, 'el botón +');
    await create.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}

test('P0 nueva compra en el teléfono: un producto de nombre largo cabe en el buscador y en la compra', async ({ page }) => {
  await openNewPurchase(page);
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill(LONG_PRODUCT);
  const result = page.getByRole('listitem', { name: `Agregar ${LONG_PRODUCT} a la compra` });
  await expect(result).toBeVisible();
  await expectOnScreen(result, 'el resultado del buscador');
  await expect(result).toContainText('Costo promedio:');
  await expect(result).not.toContainText(/Costo:/);
  await result.click();

  await expectNoSidewaysScroll(page);
  await expectOnScreen(page.getByRole('spinbutton', { name: `Cantidad de ${LONG_PRODUCT}` }), 'la cantidad');
  await expectOnScreen(page.getByRole('button', { name: `Eliminar ${LONG_PRODUCT} de la compra` }), 'la papelera');
  for (const element of await page.getByText(LONG_PRODUCT, { exact: true }).all()) {
    await expectOnScreen(element, 'el nombre del producto');
  }
});
