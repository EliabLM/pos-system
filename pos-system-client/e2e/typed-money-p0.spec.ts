import { test, expect, type Locator, type Page } from '@playwright/test';
import { createPrismaClient } from '../src/lib/prisma-client';
import { OWNER, TURNO, loginUI } from './fixtures/auth';

// #261: in every money field the typed "." is a thousands mark and only "," opens
// decimals. #263: erasing a field never changes what is typed next. The select-all
// way on the sale screens is covered in sale-p0 and quick-sale-p0.
const db = createPrismaClient();
const PREFIX = 'Dinero261';
test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await db.product.updateMany({
    where: { name: { startsWith: PREFIX }, isDeleted: false },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  await db.$disconnect();
});

const demoOrg = () => db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });

// Money is typed key by key; `fill` would set the whole value at once. The soft
// assertion lets the test go on to what actually gets stored.
async function typeMoney(input: Locator, typed: string, shown = `$${typed}`): Promise<void> {
  await input.selectText();
  await input.pressSequentially(typed);
  await expect.soft(input).toHaveValue(shown);
  // #263: and the same after erasing it with Backspace.
  await eraseAndType(input, typed, shown);
}

// #263: erase with Backspace from the end, then type without moving the caret.
async function eraseAndType(input: Locator, typed: string, shown = `$${typed}`): Promise<void> {
  await input.click();
  await input.press('End');
  for (let left = (await input.inputValue()).length; left > 0; left--) await input.press('Backspace');
  await input.pressSequentially(typed);
  await expect.soft(input).toHaveValue(shown);
}

// Both amounts of #263, erasing what the field holds each time.
async function eraseTwice(input: Locator, prefix = '$'): Promise<void> {
  await eraseAndType(input, '25.000', `${prefix}25.000`);
  await eraseAndType(input, '25.000,50', `${prefix}25.000,50`);
}

async function pick(page: Page, combobox: Locator, option: string | RegExp): Promise<void> {
  await combobox.click();
  await page.getByRole('option', { name: option }).click();
  // The closing list hands focus back later; typing before that loses the selection.
  await expect(combobox).toBeFocused();
}

test('P0 dinero abono: «25.000» abona 25.000 y la coma abre decimales', async ({ page }) => {
  const org = await demoOrg();
  const startedAt = new Date();
  await loginUI(page, OWNER);

  // A pending sale of 30.000 to pay against.
  await page.goto('/dashboard/sales/new');
  await pick(page, page.getByRole('combobox', { name: 'Seleccionar vendedor' }), 'Vendedor Demo');
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await page.getByRole('listitem', { name: 'Agregar Producto A a la venta' }).click();
  await page.getByRole('textbox', { name: 'Precio unitario de Producto A' }).fill('30000');
  await pick(page, page.getByRole('combobox', { name: 'Seleccionar estado de la venta' }), 'Pendiente');
  const due = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.getByLabel('Seleccionar fecha de vencimiento').fill(due);
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt } },
  });
  const amounts = async () =>
    (await db.salePayment.findMany({ where: { saleId: sale.id, isDeleted: false } })).map((p) =>
      p.amount.toNumber()
    );

  const row = page.getByRole('row').filter({ hasText: sale.saleNumber });
  await row.getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await page.getByRole('menuitem', { name: 'Ver Detalle' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar abono' }).click();
  const form = page.getByRole('dialog').last();
  await typeMoney(form.getByLabel('Monto'), '25.000');
  await pick(page, form.getByRole('combobox', { name: 'Método de pago' }), 'Efectivo');
  await form.getByRole('button', { name: 'Registrar abono' }).click();
  await expect(page.getByText('Abono registrado').last()).toBeVisible();
  expect(await amounts()).toEqual([25000]);

  await page.getByRole('button', { name: /^Editar abono/ }).click();
  const edit = page.getByRole('dialog').last();
  await typeMoney(edit.getByLabel('Monto'), '25.000,50');
  await edit.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Abono actualizado')).toBeVisible();
  expect(await amounts()).toEqual([25000.5]);
});

async function startPurchase(page: Page): Promise<void> {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/purchases/new');
  await page.getByRole('combobox', { name: 'Buscar proveedor' }).fill('Distrib SA');
  await page.getByRole('option', { name: /Distrib SA/ }).click();
}

test('P0 dinero compra: precio de la línea «25.000»', async ({ page }) => {
  const org = await demoOrg();
  const startedAt = new Date();
  await startPurchase(page);
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await page.getByRole('listitem', { name: 'Agregar Producto A a la compra' }).click();
  await typeMoney(page.getByRole('textbox', { name: 'Precio unitario de Producto A' }), '25.000');
  await page.getByRole('button', { name: 'Guardar como Pendiente' }).click();
  await expect(page).toHaveURL(/\/dashboard\/purchases(?:\?|$)/);
  const purchase = await db.purchase.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt } },
    include: { purchaseItems: true },
  });
  expect(purchase.purchaseItems.map((item) => item.unitPrice.toNumber())).toEqual([25000]);
});

test('P0 dinero compra con producto nuevo: costo y precio de venta', async ({ page }) => {
  const org = await demoOrg();
  const name = `${PREFIX} compra ${Date.now()}`;
  await startPurchase(page);
  await page.getByRole('button', { name: 'Crear Producto' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Ej: Cerveza Corona 355ml').fill(name);
  await pick(page, dialog.getByRole('combobox', { name: 'Seleccionar categoría' }), 'Bebidas');
  await pick(page, dialog.getByRole('combobox', { name: 'Seleccionar marca' }), 'Marca A');
  await pick(page, dialog.getByRole('combobox', { name: 'Seleccionar unidad de medida' }), /unidad/);
  await typeMoney(dialog.getByLabel('Precio de Costo'), '25.000');
  await typeMoney(dialog.getByLabel('Precio de Venta'), '30.000,50');
  await dialog.getByRole('button', { name: 'Crear Producto' }).click();
  await expect(dialog).toHaveCount(0);
  const created = await db.product.findFirstOrThrow({ where: { organizationId: org.id, name } });
  expect([created.costPrice.toNumber(), created.salePrice.toNumber()]).toEqual([25000, 30000.5]);
});

test('P0 dinero producto: costo «25.000» y precio de venta con decimales', async ({ page }) => {
  const org = await demoOrg();
  const name = `${PREFIX} producto ${Date.now()}`;
  await loginUI(page, OWNER);
  await page.goto('/dashboard/products');
  await page.getByRole('button', { name: 'Crear nuevo producto' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByPlaceholder('Ej: Nike Air Max 90 Rojo').fill(name);
  await pick(page, sheet.getByRole('combobox', { name: /Categoría/ }), 'Bebidas');
  await pick(page, sheet.getByRole('combobox', { name: /Marca/ }), 'Marca A');
  await pick(page, sheet.getByRole('combobox', { name: /Unidad de Medida/ }), /unidad/);
  await typeMoney(sheet.getByLabel('Costo *'), '25.000');
  await typeMoney(sheet.getByLabel('Precio de venta *'), '30.000,50');
  await sheet.getByPlaceholder('Stock mínimo').fill('0');
  await sheet.getByPlaceholder('Stock actual').fill('0');
  await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(sheet).toHaveCount(0);
  const created = await db.product.findFirstOrThrow({ where: { organizationId: org.id, name } });
  expect([created.costPrice.toNumber(), created.salePrice.toNumber()]).toEqual([25000, 30000.5]);
});

async function closeShift(page: Page, counted: string, shown?: string): Promise<void> {
  await page.getByRole('button', { name: 'Cerrar turno' }).click();
  await typeMoney(page.getByLabel('Efectivo contado'), counted, shown);
  await page.getByRole('button', { name: 'Registrar conteo' }).click();
  await expect(page.getByText('Efectivo esperado', { exact: true })).toBeVisible();
  await page.getByLabel('Nota del descuadre').fill('Prueba de separadores');
  await page.getByRole('button', { name: 'Cerrar turno' }).last().click();
  await expect(page.getByText('Reporte de cierre')).toBeVisible();
}

test('P0 dinero turno: base, movimiento y efectivo contado', async ({ page }) => {
  const org = await demoOrg();
  const user = await db.user.findFirstOrThrow({ where: { email: TURNO.email, isDeleted: false } });
  const startedAt = new Date();
  await loginUI(page, TURNO);
  await page.goto('/dashboard/shifts');
  await pick(page, page.getByRole('combobox', { name: 'Seleccionar caja' }), /Caja turnos/);
  await typeMoney(page.getByLabel('Base inicial'), '25.000');
  await page.getByRole('button', { name: 'Abrir turno' }).click();
  await expect(page.getByRole('main').getByText('Turno abierto', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await typeMoney(dialog.getByLabel('Monto'), '2.000,50');
  await dialog.getByLabel('Motivo').fill('Prueba de separadores');
  await dialog.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByTestId('shift-movements').getByText('Prueba de separadores')).toBeVisible();

  await closeShift(page, '26.000');
  const shift = await db.cashShift.findFirstOrThrow({
    where: { organizationId: org.id, openedById: user.id, openedAt: { gte: startedAt } },
    include: { movements: true },
  });
  expect(shift.base.toNumber()).toBe(25000);
  expect(shift.movements.map((m) => m.amount.toNumber())).toEqual([2000.5]);
  expect(shift.countedCash?.toNumber()).toBe(26000);
});

test('P0 dinero filtros de ventas: «33.000» filtra por treinta y tres mil', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales');
  // The seeded sale totals 33.000. The narrow range keeps it on the first page.
  const seeded = page.getByRole('row').filter({ hasText: 'SC-000001' });
  await page.getByRole('button', { name: 'Mostrar u ocultar filtros' }).click();
  await typeMoney(page.getByLabel('Monto mínimo'), '33.000');
  await typeMoney(page.getByLabel('Monto máximo'), '33.000,50');
  await expect(seeded).toBeVisible();
  await typeMoney(page.getByLabel('Monto mínimo'), '33.000,50');
  await expect(seeded).toHaveCount(0);
});

test('P0 dinero borrado nueva venta: precio y monto de pago', async ({ page }) => {
  const org = await demoOrg();
  const startedAt = new Date();
  await loginUI(page, OWNER);
  await page.goto('/dashboard/sales/new');
  await pick(page, page.getByRole('combobox', { name: 'Seleccionar vendedor' }), 'Vendedor Demo');
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await page.getByRole('listitem', { name: 'Agregar Producto A a la venta' }).click();
  const price = page.getByRole('textbox', { name: 'Precio unitario de Producto A' });
  const amount = page.getByRole('textbox', { name: 'Monto para Efectivo' });
  // A zero is shown as empty, so cents under one peso and "-" are checked apart.
  for (const input of [price, amount]) {
    await typeMoney(input, '0,50');
    await eraseAndType(input, '-25.000', '$25.000');
    await eraseTwice(input);
  }
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt } },
    include: { saleItems: true, salePayments: true },
  });
  expect(sale.saleItems.map((item) => item.unitPrice.toNumber())).toEqual([25000.5]);
  expect(sale.salePayments.map((payment) => payment.amount.toNumber())).toEqual([25000.5]);
});

test('P0 dinero borrado venta rápida: precio', async ({ page }) => {
  const org = await demoOrg();
  const startedAt = new Date();
  await loginUI(page, OWNER);
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill('Producto A');
  await page.getByRole('option', { name: /Producto A/ }).first().click();
  await expect(dialog.getByText('Resumen de Totales')).toBeVisible();
  await eraseTwice(dialog.getByRole('textbox', { name: 'Precio unitario del producto' }), '$ ');
  await dialog.getByRole('button', { name: 'Registrar Venta' }).click();
  await expect(dialog).toHaveCount(0);
  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt }, notes: 'Venta rápida' },
    include: { saleItems: true },
  });
  expect(sale.saleItems.map((item) => item.unitPrice.toNumber())).toEqual([25000.5]);
});

test('P0 dinero borrado compra: precio de la línea', async ({ page }) => {
  const org = await demoOrg();
  const startedAt = new Date();
  await startPurchase(page);
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await page.getByRole('listitem', { name: 'Agregar Producto A a la compra' }).click();
  await eraseTwice(page.getByRole('textbox', { name: 'Precio unitario de Producto A' }));
  await page.getByRole('button', { name: 'Guardar como Pendiente' }).click();
  await expect(page).toHaveURL(/\/dashboard\/purchases(?:\?|$)/);
  const purchase = await db.purchase.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt } },
    include: { purchaseItems: true },
  });
  expect(purchase.purchaseItems.map((item) => item.unitPrice.toNumber())).toEqual([25000.5]);
});

test('P0 dinero borrado compra con producto nuevo: costo y precio de venta', async ({ page }) => {
  const org = await demoOrg();
  const name = `${PREFIX} borrado ${Date.now()}`;
  await startPurchase(page);
  await page.getByRole('button', { name: 'Crear Producto' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Ej: Cerveza Corona 355ml').fill(name);
  await pick(page, dialog.getByRole('combobox', { name: 'Seleccionar categoría' }), 'Bebidas');
  await pick(page, dialog.getByRole('combobox', { name: 'Seleccionar marca' }), 'Marca A');
  await pick(page, dialog.getByRole('combobox', { name: 'Seleccionar unidad de medida' }), /unidad/);
  // The bug shows once a figure was already typed.
  for (const label of ['Precio de Costo', 'Precio de Venta']) {
    await typeMoney(dialog.getByLabel(label), '1.000');
    await eraseTwice(dialog.getByLabel(label));
  }
  await dialog.getByRole('button', { name: 'Crear Producto' }).click();
  await expect(dialog).toHaveCount(0);
  const created = await db.product.findFirstOrThrow({ where: { organizationId: org.id, name } });
  expect([created.costPrice.toNumber(), created.salePrice.toNumber()]).toEqual([25000.5, 25000.5]);
});

test('P0 dinero borrado al editar un producto: costo y precio de venta', async ({ page }) => {
  const org = await demoOrg();
  const [category, brand, unit] = await Promise.all([
    db.category.findFirstOrThrow({ where: { organizationId: org.id, name: 'Bebidas', isDeleted: false } }),
    db.brand.findFirstOrThrow({ where: { organizationId: org.id, name: 'Marca A', isDeleted: false } }),
    db.unitMeasure.findFirstOrThrow({ where: { organizationId: org.id, isDeleted: false } }),
  ]);
  const product = await db.product.create({
    data: {
      organizationId: org.id,
      name: `${PREFIX} editar ${Date.now()}`,
      categoryId: category.id,
      brandId: brand.id,
      unitMeasureId: unit.id,
      costPrice: 1000,
      salePrice: 2000,
    },
  });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/products');
  await page.getByPlaceholder(/Buscar/).first().fill(product.name);
  // The debounced search redraws the table and would close an already open menu.
  await expect(page.getByRole('row')).toHaveCount(2); // header and the product
  await page.getByRole('row').filter({ hasText: product.name }).getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Editar producto' }).click();
  const sheet = page.getByRole('dialog');
  await eraseTwice(sheet.getByLabel('Costo *'));
  await eraseTwice(sheet.getByLabel('Precio de venta *'));
  await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(sheet).toHaveCount(0);
  const saved = await db.product.findUniqueOrThrow({ where: { id: product.id } });
  expect([saved.costPrice.toNumber(), saved.salePrice.toNumber()]).toEqual([25000.5, 25000.5]);
});
