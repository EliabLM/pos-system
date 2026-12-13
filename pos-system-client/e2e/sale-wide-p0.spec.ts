import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const STAMP = Date.now();
const LONG_PRODUCT =
  `Aguardiente Antioqueño sin azúcar edición especial de colección caja por doce botellas de 750 ml ${STAMP}`.slice(-110);

let productId: string | undefined;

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
});

test.afterAll(async () => {
  await db.product.deleteMany({ where: { id: productId } });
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
