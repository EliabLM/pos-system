import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const PREFIX = 'Costo660';
test.afterAll(async () => {
  await db.product.updateMany({
    where: { name: { startsWith: PREFIX }, isDeleted: false },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  await db.$disconnect();
});

async function pick(page: Page, combobox: Locator, option: string | RegExp): Promise<void> {
  await combobox.click();
  await page.getByRole('option', { name: option }).click();
  await expect(combobox).toBeFocused();
}

test('P0 precio bajo el costo: el formulario advierte y deja guardar', async ({ page }) => {
  const name = `${PREFIX} ${Date.now()}`;
  await loginUI(page, OWNER);
  await page.goto('/dashboard/products');
  await page.getByRole('button', { name: 'Crear nuevo producto' }).click();
  const sheet = page.getByRole('dialog');
  await pick(page, sheet.getByRole('combobox', { name: /Categoría/ }), 'Bebidas');
  await pick(page, sheet.getByRole('combobox', { name: /Marca/ }), 'Marca A');
  await pick(page, sheet.getByRole('combobox', { name: /Unidad de Medida/ }), /unidad/);
  await sheet.getByPlaceholder('Stock mínimo').fill('0');
  await sheet.getByPlaceholder('Stock actual').fill('0');
  await sheet.getByPlaceholder('Nombre del producto').fill(name);

  const cost = sheet.getByLabel('Costo promedio *');
  const price = sheet.getByLabel('Precio de venta *');
  const warning = sheet.getByRole('alert').filter({ hasText: 'Precio bajo el costo' });

  await cost.fill('9000');
  await price.fill('9000');
  await expect(warning).toHaveCount(0);
  await price.fill('8500');
  await expect(warning).toContainText('pérdidas: $500 por unidad');
  await price.fill('9500');
  await expect(warning).toHaveCount(0);
  await cost.fill('10000');
  await expect(warning).toContainText('pérdidas: $500 por unidad');

  await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(sheet).toHaveCount(0);
  const saved = await db.product.findFirstOrThrow({ where: { name, isDeleted: false } });
  expect([saved.costPrice.toNumber(), saved.salePrice.toNumber()]).toEqual([10000, 9500]);
});
