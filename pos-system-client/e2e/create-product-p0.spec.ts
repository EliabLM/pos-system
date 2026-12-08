import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
test.afterAll(async () => {
  await db.$disconnect();
});

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('El elemento no está visible');
  return box;
}

async function pick(page: Page, combobox: Locator, option: string): Promise<void> {
  await combobox.click();
  await page.getByRole('option', { name: option }).click();
  await expect(combobox).toBeFocused();
}

// #267: the dialog used to paint «Marca» over «Categoría» and push «Cancelar» out.
test('P0 compras: a 390 px Crear Producto cabe en la pantalla, con un campo debajo de otro', async ({ page }) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  // Long names are the worst case: a chosen option may not widen the dialog.
  const suffix = Date.now();
  const category = await db.category.create({
    data: { organizationId: organization.id, name: `Bebidas alcohólicas importadas de temporada E2E ${suffix}` },
  });
  const brand = await db.brand.create({
    data: { organizationId: organization.id, name: `Industria Licorera Departamental de Antioquia E2E ${suffix}` },
  });

  try {
    // The login fixture waits for the desktop sidebar: narrow the screen afterwards.
    await loginUI(page, OWNER);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard/purchases/new');
    await page.getByRole('button', { name: 'Crear Producto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Crear Nuevo Producto' });

    const categoryField = dialog.getByRole('combobox', { name: 'Seleccionar categoría' });
    const brandField = dialog.getByRole('combobox', { name: 'Seleccionar marca' });
    const unitField = dialog.getByRole('combobox', { name: 'Seleccionar unidad de medida' });
    await pick(page, categoryField, category.name);
    await pick(page, brandField, brand.name);

    const categoryBox = await boxOf(categoryField);
    const brandBox = await boxOf(brandField);
    const unitBox = await boxOf(unitField);
    expect(brandBox.y).toBeGreaterThanOrEqual(categoryBox.y + categoryBox.height);
    expect(unitBox.y).toBeGreaterThanOrEqual(brandBox.y + brandBox.height);

    // Nothing sticks out sideways; the clipped overflow has no scrollbar, so measure each field.
    const frame = await boxOf(dialog);
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(390);
    expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    for (const field of await dialog.locator('input:visible, textarea, [role="combobox"]').all()) {
      const box = await boxOf(field);
      expect(box.x).toBeGreaterThanOrEqual(frame.x);
      expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
    }

    // The body scrolls inside the dialog: the last field can be reached above the buttons.
    const description = dialog.getByRole('textbox', { name: 'Descripción del producto' });
    await description.scrollIntoViewIfNeeded();
    await expect(description).toBeInViewport({ ratio: 1 });
    const descriptionBox = await boxOf(description);
    const cancelBox = await boxOf(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(descriptionBox.y + descriptionBox.height).toBeLessThanOrEqual(cancelBox.y);

    for (const name of ['Cancelar', 'Crear Producto']) {
      const box = await boxOf(dialog.getByRole('button', { name }));
      expect(box.y, name).toBeGreaterThanOrEqual(frame.y);
      expect(box.y + box.height, name).toBeLessThanOrEqual(frame.y + frame.height);
    }
  } finally {
    const deleted = { isDeleted: true, deletedAt: new Date() };
    await db.category.update({ where: { id: category.id }, data: deleted });
    await db.brand.update({ where: { id: brand.id }, data: deleted });
  }
});

// #270: from 768 px a long name widened its field and painted it over the next one.
test('P0 compras: en escritorio un nombre largo se recorta dentro de su campo en Crear Producto', async ({ page }) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const suffix = Date.now();
  const category = await db.category.create({
    data: { organizationId: organization.id, name: `Bebidas alcohólicas importadas de temporada E2E ${suffix}` },
  });
  const brand = await db.brand.create({
    data: { organizationId: organization.id, name: `Industria Licorera Departamental de Antioquia E2E ${suffix}` },
  });
  // «Unidad de Medida» is twice as wide: it takes a longer name to overflow it.
  const unit = await db.unitMeasure.create({
    data: {
      organizationId: organization.id,
      name: `Caja máster de veinticuatro botellas de setecientos cincuenta mililitros E2E ${suffix}`,
      abbreviation: `cj${suffix}`,
    },
  });

  try {
    await loginUI(page, OWNER);
    await page.goto('/dashboard/purchases/new');
    await page.getByRole('button', { name: 'Crear Producto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Crear Nuevo Producto' });

    const categoryField = dialog.getByRole('combobox', { name: 'Seleccionar categoría' });
    const brandField = dialog.getByRole('combobox', { name: 'Seleccionar marca' });
    const unitField = dialog.getByRole('combobox', { name: 'Seleccionar unidad de medida' });
    await pick(page, categoryField, category.name);
    await pick(page, brandField, brand.name);
    await pick(page, unitField, `${unit.name} (${unit.abbreviation})`);

    for (const width of [768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });

      // One reading for everything: the dialog glides to its new place after a resize.
      const [categoryCell, brandCell, unitCell] = await dialog.evaluate((node) =>
        ['categoryId', 'brandId', 'unitMeasureId'].map((id) => {
          const field = node.querySelector(`#${id}`);
          const value = field?.querySelector('[data-slot="select-value"]');
          if (!field?.parentElement || !value) throw new Error(`Falta el campo ${id}`);
          const box = field.getBoundingClientRect();
          return {
            top: box.top,
            left: box.left,
            right: box.right,
            cellRight: field.parentElement.getBoundingClientRect().right,
            valueRight: value.getBoundingClientRect().right,
            clipped: value.scrollWidth > value.clientWidth && getComputedStyle(value).overflowX === 'hidden',
          };
        }),
      );

      // Category and brand share a row: one ends before the other starts.
      expect(brandCell.top, `${width} px`).toBe(categoryCell.top);
      expect(categoryCell.right, `${width} px`).toBeLessThanOrEqual(brandCell.left);

      for (const cell of [categoryCell, brandCell, unitCell]) {
        expect(cell.right, `${width} px`).toBeLessThanOrEqual(cell.cellRight);
        // The name does not fit, and what is left over stays hidden inside the field.
        expect(cell.valueRight, `${width} px`).toBeLessThanOrEqual(cell.right);
        expect(cell.clipped, `${width} px`).toBe(true);
      }
    }
  } finally {
    const deleted = { isDeleted: true, deletedAt: new Date() };
    await db.category.update({ where: { id: category.id }, data: deleted });
    await db.brand.update({ where: { id: brand.id }, data: deleted });
    await db.unitMeasure.update({ where: { id: unit.id }, data: deleted });
  }
});
