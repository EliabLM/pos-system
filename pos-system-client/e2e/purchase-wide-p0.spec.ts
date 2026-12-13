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
    data: { organizationId, name: LONG_PRODUCT, sku: `AGU-ANCHO-${STAMP}`, costPrice: 1250000, salePrice: 1500000 },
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

for (const width of [768, 1024, 1280, 1366]) {
  test(`P0 nueva compra a ${width} px: un producto de nombre muy largo no ensancha la página`, async ({ page }) => {
    expect(LONG_PRODUCT).toHaveLength(110);
    await page.setViewportSize({ width, height: 800 });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/purchases/new');
    const result = page.getByRole('listitem', { name: `Agregar ${LONG_PRODUCT} a la compra` });
    await expect(result).toBeVisible();

    await expectNoSidewaysScroll(page);
    await expectOnScreen(result, width, 'el resultado del buscador');
    await expectOnScreen(result.getByText(LONG_PRODUCT, { exact: true }), width, 'el nombre en la lista');
    await result.click();

    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('spinbutton', { name: `Cantidad de ${LONG_PRODUCT}` }), width, 'la cantidad');
    await expectOnScreen(page.getByRole('button', { name: `Eliminar ${LONG_PRODUCT} de la compra` }), width, 'la papelera');
    for (const element of await page.getByText(LONG_PRODUCT, { exact: true }).all()) {
      await expectOnScreen(element, width, 'el nombre del producto');
    }
    const chosenName = page.locator('p').getByText(LONG_PRODUCT, { exact: true }).last();
    const nameBox = await chosenName.boundingBox();
    expect(nameBox?.width, 'ancho que le queda al nombre elegido').toBeGreaterThanOrEqual(200);
  });
}
