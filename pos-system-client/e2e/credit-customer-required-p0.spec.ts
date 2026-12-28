import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { TURNO, loginUI } from './fixtures/auth';

const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());
test.describe.configure({ mode: 'serial' });

const MESSAGE = 'Escoge el cliente: una venta a crédito necesita saber a quién cobrarle';

async function closeAnyOpenShift(page: Page): Promise<void> {
  await page.goto('/dashboard/shifts');
  const openCard = page.getByRole('main').getByText('Turno abierto', { exact: true });
  await expect(openCard.or(page.getByRole('combobox', { name: 'Seleccionar caja' }))).toBeVisible();
  if (!(await openCard.isVisible())) return;

  await page.getByRole('button', { name: 'Cerrar turno' }).click();
  await page.getByLabel('Efectivo contado').fill('0');
  await page.getByRole('button', { name: 'Registrar conteo' }).click();
  const note = page.getByLabel('Nota del descuadre');
  await note.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  if (await note.isVisible()) await note.fill('Limpieza de cliente obligatorio');
  await page.getByRole('button', { name: 'Cerrar turno' }).last().click();
  await expect(page.getByText('Reporte de cierre')).toBeVisible({ timeout: 15000 });
}

async function openShift(page: Page): Promise<void> {
  await page.goto('/dashboard/shifts');
  await page.getByRole('combobox', { name: 'Seleccionar caja' }).click();
  await page.getByRole('option', { name: /Caja turnos/ }).click();
  await page.getByLabel('Base inicial').fill('0');
  await page.getByRole('button', { name: 'Abrir turno' }).click();
  await expect(page.getByRole('main').getByText('Turno abierto', { exact: true })).toBeVisible();
}

async function fillCreditSaleWithoutCustomer(page: Page): Promise<void> {
  await page.goto('/dashboard/sales/new');
  await expect(page.getByRole('heading', { name: 'Crear Nueva Factura' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await page.getByRole('option', { name: 'Vendedor Demo' }).click();
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill('Producto A');
  await page.getByRole('listitem', { name: 'Agregar Producto A a la venta' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Cantidad de Producto A' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Seleccionar estado de la venta' }).click();
  await page.getByRole('option', { name: 'Pendiente' }).click();
  const due = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.getByLabel('Seleccionar fecha de vencimiento').fill(due);
}

test('P0 cliente obligatorio: a crédito sin cliente dice qué falta y no pierde lo escrito', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const startedAt = new Date();

  await loginUI(page, TURNO);
  await closeAnyOpenShift(page);
  await openShift(page);
  await fillCreditSaleWithoutCustomer(page);

  await page.getByRole('button', { name: 'Crear Factura' }).click();

  await expect(page.getByRole('alert').filter({ hasText: MESSAGE })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/sales\/new/);
  await expect(page.getByRole('spinbutton', { name: 'Cantidad de Producto A' })).toBeVisible();
  await expect(page.getByLabel('Seleccionar fecha de vencimiento')).not.toHaveValue('');
  expect(await db.sale.count({ where: { organizationId: org.id, createdAt: { gte: startedAt } } })).toBe(0);

  await page.getByRole('combobox', { name: 'Buscar cliente' }).fill('Juan');
  await page.getByRole('listbox', { name: 'Lista de clientes' }).getByRole('option', { name: /Juan/ }).first().click();
  await expect(page.getByRole('alert').filter({ hasText: MESSAGE })).toHaveCount(0);
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);

  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, createdAt: { gte: startedAt } },
    orderBy: { createdAt: 'desc' },
  });
  expect(sale.status).toBe('PENDING');
  expect(sale.customerId).not.toBeNull();
});

test('P0 cliente obligatorio: una venta pagada no lo pide', async ({ page }) => {
  await loginUI(page, TURNO);
  await page.goto('/dashboard/sales/new');
  await expect(page.getByRole('heading', { name: 'Crear Nueva Factura' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cliente' })).toBeVisible();
  await expect(page.getByText('necesita cliente')).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Seleccionar estado de la venta' }).click();
  await page.getByRole('option', { name: 'Pendiente' }).click();
  await expect(page.getByText('Una venta a crédito necesita cliente para saber a quién cobrarle.')).toBeVisible();

  await page.getByRole('combobox', { name: 'Seleccionar estado de la venta' }).click();
  await page.getByRole('option', { name: 'Pagada' }).click();
  await expect(page.getByText('necesita cliente')).toHaveCount(0);
});
