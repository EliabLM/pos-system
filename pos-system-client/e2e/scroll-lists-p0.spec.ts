import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const STAMP = Date.now();
const MANY = `Muchos${STAMP}`;
const FEW = `Pocos${STAMP}`;
const SUPPLIERS = `Surtidor${STAMP}`;
const PRODUCT = `Detalle largo E2E ${STAMP}`;
const WIDTHS = [360, 768];
const HEIGHT = 800;

let productId: string | undefined;

test.beforeAll(async () => {
  const { id: organizationId } = await db.organization.findFirstOrThrow({
    where: { name: 'Pos Demo Org', isDeleted: false },
  });
  const many = Array.from({ length: 14 }, (_, i) => ({ organizationId, firstName: MANY, lastName: `Cliente ${i + 1}` }));
  const few = Array.from({ length: 2 }, (_, i) => ({ organizationId, firstName: FEW, lastName: `Cliente ${i + 1}` }));
  await db.customer.createMany({ data: [...many, ...few] });
  await db.supplier.createMany({
    data: Array.from({ length: 14 }, (_, i) => ({ organizationId, name: `${SUPPLIERS} ${i + 1}` })),
  });
  const product = await db.product.create({
    data: { organizationId, name: PRODUCT, costPrice: 1000, salePrice: 2000 },
  });
  productId = product.id;
});

test.afterAll(async () => {
  await db.customer.deleteMany({ where: { firstName: { in: [MANY, FEW] } } });
  await db.supplier.deleteMany({ where: { name: { startsWith: SUPPLIERS } } });
  await db.product.deleteMany({ where: { id: productId } });
  await db.$disconnect();
});

const scrollBox = (area: Locator) => area.locator('[data-slot="scroll-area-viewport"]');

async function measure(viewport: Locator): Promise<{ visible: number; total: number }> {
  return viewport.evaluate((element) => ({ visible: element.clientHeight, total: element.scrollHeight }));
}

async function openList(page: Page, combobox: string, list: string, search: string, count: number) {
  await page.getByRole('combobox', { name: combobox }).fill(search);
  const listbox = page.getByRole('listbox', { name: list });
  await expect(listbox.getByRole('option')).toHaveCount(count);
  await listbox.getByRole('button', { name: /^Crear nuevo/ }).scrollIntoViewIfNeeded();
  return listbox;
}

async function wheelToEnd(page: Page, listbox: Locator, last: Locator): Promise<void> {
  const viewport = scrollBox(listbox);
  const { visible, total } = await measure(viewport);
  expect(visible, 'alto visible de la lista').toBeLessThanOrEqual(320);
  expect(total, 'la lista tiene más de lo que muestra').toBeGreaterThan(visible);
  await expect(last).not.toBeInViewport({ ratio: 1 });
  await viewport.hover();
  await page.mouse.wheel(0, total);
  await expect(last).toBeInViewport({ ratio: 1 });
}

for (const width of WIDTHS) {
  test(`P0 nueva venta a ${width} px: la lista de clientes se desplaza hasta el último y se elige`, async ({ page }) => {
    await page.setViewportSize({ width, height: HEIGHT });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/sales/new');
    const listbox = await openList(page, 'Buscar cliente', 'Lista de clientes', MANY, 14);
    const last = listbox.getByRole('option').last();
    const name = (await last.locator('span').first().innerText()).trim();

    await wheelToEnd(page, listbox, last);
    await expect(listbox.getByRole('button', { name: 'Crear nuevo cliente' })).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(page.locator('[data-slot="badge"]').filter({ hasText: name })).toBeVisible();
  });
}

test('P0 nueva venta: el último cliente se elige con el teclado', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: HEIGHT });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales/new');
  const listbox = await openList(page, 'Buscar cliente', 'Lista de clientes', MANY, 14);
  const last = listbox.getByRole('option').last();
  const name = (await last.locator('span').first().innerText()).trim();

  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(last).toBeFocused({ timeout: 100 });
  }).toPass({ intervals: [0] });
  expect((await measure(scrollBox(listbox))).visible, 'alto visible de la lista').toBeLessThanOrEqual(320);
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-slot="badge"]').filter({ hasText: name })).toBeVisible();
});

test.describe('con el dedo', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: HEIGHT } });

  test('P0 nueva venta: la lista de clientes se desplaza deslizando', async ({ page }) => {
    await loginUI(page, OWNER);
    await page.goto('/dashboard/sales/new');
    const listbox = await openList(page, 'Buscar cliente', 'Lista de clientes', MANY, 14);
    const viewport = scrollBox(listbox);
    const box = await viewport.boundingBox();
    if (!box) throw new Error('la lista no está en la pantalla');

    const session = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const start = box.y + box.height - 20;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: start }] });
    for (let step = 1; step <= 10; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: start - step * 25 }] });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);
  });
});

test('P0 nueva venta: con pocos clientes la lista mide lo que ocupan', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales/new');
  const listbox = await openList(page, 'Buscar cliente', 'Lista de clientes', FEW, 2);
  const { visible, total } = await measure(scrollBox(listbox));
  expect(total).toBe(visible);
  const content = await scrollBox(listbox).locator('> div').boundingBox();
  const area = await listbox.locator('[data-slot="scroll-area"]').boundingBox();
  expect(area?.height).toBe(content?.height);
});

test('P0 nueva compra: la lista de proveedores se desplaza hasta el último y se elige', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/purchases/new');
  const listbox = await openList(page, 'Buscar proveedor', 'Lista de proveedores', SUPPLIERS, 14);
  const last = listbox.getByRole('option').last();
  const name = (await last.locator('span').first().innerText()).trim();

  await wheelToEnd(page, listbox, last);
  await last.click();
  await expect(page.locator('[data-slot="badge"]').filter({ hasText: name })).toBeVisible();
});

async function expectScrollsToEnd(page: Page, dialog: Locator): Promise<void> {
  const viewport = scrollBox(dialog);
  const { visible, total } = await measure(viewport);
  expect(total, 'el contenido del diálogo no cabe').toBeGreaterThan(visible);
  await viewport.hover();
  await page.mouse.wheel(0, total);
  await expect
    .poll(() => viewport.evaluate((element) => Math.round(element.scrollHeight - element.clientHeight - element.scrollTop)))
    .toBeLessThanOrEqual(1);
}

for (const width of WIDTHS) {
  test(`P0 productos a ${width} px: el detalle se desplaza hasta el final`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/products');
    await page.getByPlaceholder('Buscar por nombre, SKU o código de barras...').fill(PRODUCT);
    await expect(page.getByRole('row')).toHaveCount(2);
    await page.getByRole('row').filter({ hasText: PRODUCT }).getByRole('button', { name: 'Abrir menú de acciones' }).click();
    await page.getByRole('menuitem', { name: 'Ver detalle' }).click();
    await expectScrollsToEnd(page, page.getByRole('dialog'));
  });

  test(`P0 nueva compra a ${width} px: el formulario de producto se desplaza hasta el final`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/purchases/new');
    await page.getByRole('button', { name: 'Crear Producto' }).click();
    await expectScrollsToEnd(page, page.getByRole('dialog'));
  });
}
