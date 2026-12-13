import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { CONFLICT, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const PHONE_WIDTHS = [320, 360, 390];
const PRODUCT = `Gaseosa botones E2E ${Date.now()}`;

let productId: string | undefined;

test.beforeAll(async () => {
  const { id: organizationId } = await db.organization.findFirstOrThrow({
    where: { name: 'Pos Demo Org', isDeleted: false },
  });
  const product = await db.product.create({
    data: { organizationId, name: PRODUCT, costPrice: 1000, salePrice: 2000, currentStock: 1 },
  });
  productId = product.id;
});

test.afterAll(async () => {
  await db.product.updateMany({ where: { id: productId }, data: { isDeleted: true, deletedAt: new Date() } });
  await db.$disconnect();
});

async function expectFullSizeButtons(page: Page, buttons: Locator[]): Promise<void> {
  for (const width of PHONE_WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    for (const button of buttons) {
      const size = await button.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        width: element.getBoundingClientRect().width,
        rowWidth: element.parentElement?.getBoundingClientRect().width,
      }));
      expect(size.height, `alto a ${width} px`).toBe(44);
      expect(size.width, `ancho a ${width} px`).toBe(size.rowWidth);
    }
  }
}

test('P0 nueva venta en el teléfono: los botones miden 44 px de alto y ocupan todo el ancho', async ({ page }) => {
  await loginUI(page, CONFLICT);
  await page.goto('/dashboard/sales/new');
  const cancel = page.getByRole('button', { name: 'Cancelar', exact: true });
  await expectFullSizeButtons(page, [page.getByRole('button', { name: 'Crear Factura' }), cancel]);

  await page.getByRole('textbox', { name: 'Buscar productos' }).fill(PRODUCT);
  await page.getByRole('listitem', { name: `Agregar ${PRODUCT} a la venta` }).click();
  await page.getByRole('spinbutton', { name: `Cantidad de ${PRODUCT}` }).fill('4');
  await expectFullSizeButtons(page, [page.getByRole('button', { name: 'Enviar para aprobación' }), cancel]);
});
