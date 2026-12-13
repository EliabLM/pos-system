import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const STAMP = Date.now();
const LONG_PRODUCT =
  `Aguardiente Antioqueño sin azúcar edición especial de colección caja por doce botellas de 750 ml ${STAMP}`.slice(-110);

const LONG_FIRST_NAME = 'María Fernanda de los Ángeles del Perpetuo Socorro';
const LONG_LAST_NAME = `Rodríguez Santamaría Villavicencio de la Santísima Trinidad ${STAMP}`.slice(-59);
const LONG_CUSTOMER = `${LONG_FIRST_NAME} ${LONG_LAST_NAME}`;
const LONG_EMAIL = `maria.fernanda.rodriguez.santamaria.villavicencio.${STAMP}@distribuidoralacordillera.com.co`;

let productId: string | undefined;
let customerId: string | undefined;

test.beforeAll(async () => {
  const { id: organizationId } = await db.organization.findFirstOrThrow({
    where: { name: 'Pos Demo Org', isDeleted: false },
  });
  const product = await db.product.create({
    data: {
      organizationId,
      name: LONG_PRODUCT,
      sku: `AGU-VENTA-${STAMP}`,
      costPrice: 1250000,
      salePrice: 1500000,
      currentStock: 5,
    },
  });
  productId = product.id;
  const customer = await db.customer.create({
    data: { organizationId, firstName: LONG_FIRST_NAME, lastName: LONG_LAST_NAME, email: LONG_EMAIL },
  });
  customerId = customer.id;
});

test.afterAll(async () => {
  await db.product.deleteMany({ where: { id: productId } });
  await db.customer.deleteMany({ where: { id: customerId } });
  await db.$disconnect();
});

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

async function expectOnScreen(locator: Locator, width: number, what: string): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${what} no está en la pantalla`);
  expect(box.x, `${what}: borde izquierdo`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what}: borde derecho`).toBeLessThanOrEqual(width);
}

async function expectWholeName(name: Locator): Promise<void> {
  const hidden = await name.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(hidden, 'píxeles del nombre que quedan recortados').toBeLessThanOrEqual(0);
}

for (const width of [360, 768, 1024, 1280, 1366]) {
  test(`P0 nueva venta a ${width} px: un producto de nombre muy largo no ensancha la página`, async ({ page }) => {
    expect(LONG_PRODUCT).toHaveLength(110);
    await page.setViewportSize({ width, height: 800 });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/sales/new');
    await page.getByRole('textbox', { name: 'Buscar productos' }).fill(LONG_PRODUCT.slice(-60));
    const result = page.getByRole('listitem', { name: `Agregar ${LONG_PRODUCT} a la venta` });
    await expect(result).toBeVisible();
    await expect(page.getByRole('listitem', { name: /^Agregar .* a la venta$/ })).toHaveCount(1);

    await expectNoSidewaysScroll(page);
    await expectOnScreen(result, width, 'el resultado del buscador');
    await expectWholeName(result.getByText(LONG_PRODUCT, { exact: true }));
    await result.click();

    const quantity = page.getByRole('spinbutton', { name: `Cantidad de ${LONG_PRODUCT}` });
    await expect(quantity).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(quantity, width, 'la cantidad');
    await expectOnScreen(page.getByRole('button', { name: `Eliminar ${LONG_PRODUCT} de la venta` }), width, 'la papelera');
    const chosenName = page.locator('p').getByText(LONG_PRODUCT, { exact: true }).last();
    await expectOnScreen(chosenName, width, 'el nombre elegido');
    await expectWholeName(chosenName);
    const nameBox = await chosenName.boundingBox();
    expect(nameBox?.width, 'ancho que le queda al nombre elegido').toBeGreaterThanOrEqual(200);
  });
}

for (const width of [360, 768, 1024, 1280, 1366]) {
  test(`P0 nueva venta a ${width} px: un cliente de nombre muy largo no ensancha la página`, async ({ page }) => {
    expect(LONG_CUSTOMER).toHaveLength(110);
    await page.setViewportSize({ width, height: 800 });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/sales/new');
    const search = page.getByRole('combobox', { name: 'Buscar cliente' });
    await search.fill(LONG_LAST_NAME);
    const option = page.getByRole('option', { name: new RegExp(LONG_FIRST_NAME) });
    await expect(page.getByRole('option')).toHaveCount(1);
    await expectOnScreen(option, width, 'el cliente de la lista');
    await expectWholeName(option.getByText(LONG_CUSTOMER, { exact: true }));
    await expectWholeName(option.getByText(LONG_EMAIL, { exact: true }));
    await option.click();

    const clear = page.getByRole('button', { name: 'Limpiar selección de cliente' });
    await expect(clear).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(clear, width, 'el botón para quitar el cliente');
    const name = page.getByText(LONG_CUSTOMER, { exact: true });
    const email = page.getByText(LONG_EMAIL, { exact: true });
    for (const [text, what] of [[name, 'el nombre del cliente'], [email, 'el correo del cliente']] as const) {
      await expectOnScreen(text, width, what);
      await expectWholeName(text);
      const textBox = await text.boundingBox();
      const clearBox = await clear.boundingBox();
      if (!textBox || !clearBox) throw new Error(`${what} no está en la pantalla`);
      expect(textBox.x + textBox.width, `${what} no se monta sobre el botón`).toBeLessThanOrEqual(clearBox.x);
    }
    const clearBox = await clear.boundingBox();
    expect(clearBox?.width, 'ancho del botón para quitar el cliente').toBeGreaterThanOrEqual(36);
    expect(clearBox?.height, 'alto del botón para quitar el cliente').toBeGreaterThanOrEqual(36);

    await clear.click();
    await expect(search).toBeVisible();
  });
}
