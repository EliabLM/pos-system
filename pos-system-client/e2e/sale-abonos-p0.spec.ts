import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '../src/generated/prisma';
import { TURNO, loginUI } from './fixtures/auth';

// Read-only verification queries: Next is the only writer during the tests.
const db = new PrismaClient();
test.afterAll(async () => db.$disconnect());
test.describe.configure({ mode: 'serial' });

async function closeAnyOpenShift(page: Page): Promise<void> {
  await page.goto('/dashboard/shifts');
  const openCard = page.getByRole('main').getByText('Turno abierto', { exact: true });
  // Wait for the page to settle on either state before deciding.
  await expect(openCard.or(page.getByRole('combobox', { name: 'Seleccionar caja' }))).toBeVisible();
  if (!(await openCard.isVisible())) return;

  await page.getByRole('button', { name: 'Cerrar turno' }).click();
  await page.getByLabel('Efectivo contado').fill('0');
  await page.getByRole('button', { name: 'Registrar conteo' }).click();
  const note = page.getByLabel('Nota del descuadre');
  // The note only appears once the count shows a mismatch.
  await note.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  if (await note.isVisible()) await note.fill('Limpieza de abonos');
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

async function createPendingSaleOfProductA(page: Page): Promise<void> {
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
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/);
}

async function openSaleDetail(page: Page, saleNumber: string): Promise<void> {
  await page.goto('/dashboard/sales');
  const row = page.getByRole('row').filter({ hasText: saleNumber });
  await row.getByRole('button', { name: 'Abrir menú de acciones' }).click();
  await page.getByRole('menuitem', { name: 'Ver Detalle' }).click();
  await expect(page.getByRole('dialog').getByText('Saldo pendiente:')).toBeVisible();
}

async function registerAbono(page: Page, amount: string): Promise<void> {
  const detail = page.getByRole('dialog');
  await detail.getByRole('button', { name: 'Registrar abono' }).click();
  const form = page.getByRole('dialog').last();
  await form.getByLabel('Monto').fill(amount);
  await form.getByRole('combobox', { name: 'Método de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await form.getByRole('button', { name: 'Registrar abono' }).click();
  await expect(page.getByText('Abono registrado').last()).toBeVisible();
}

test('P0 abonos: venta pendiente → abono parcial → abono final → Pagada', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const product = await db.product.findFirstOrThrow({
    where: { organizationId: org.id, sku: 'SKU001', isDeleted: false },
  });
  const total = product.salePrice.toNumber();
  const first = Math.floor(total / 2);
  const startedAt = new Date();

  await loginUI(page, TURNO);
  await closeAnyOpenShift(page);
  await openShift(page);
  try {
    await createPendingSaleOfProductA(page);

    const sale = await db.sale.findFirstOrThrow({
      where: { organizationId: org.id, createdAt: { gte: startedAt }, saleItems: { some: { productId: product.id } } },
      orderBy: { createdAt: 'desc' },
    });
    expect(sale.status).toBe('PENDING');

    await openSaleDetail(page, sale.saleNumber);
    await registerAbono(page, String(first));
    await expect.poll(async () => (await db.sale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('PENDING');
    const balance = page.getByText('Saldo pendiente:').locator('xpath=following-sibling::p');
    try {
      await expect(balance).toContainText(String(total - first).replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
    } catch (error) {
      // Diagnostic for CI: what the page shows when the balance is missing.
      const text = (await page.locator('body').innerText()).slice(0, 1500);
      throw new Error(`saldo no visible; dialogs=${await page.getByRole('dialog').count()}; url=${page.url()}; body=${text}`, { cause: error });
    }

    await registerAbono(page, String(total - first));
    await expect.poll(async () => (await db.sale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('PAID');
    const payments = await db.salePayment.findMany({ where: { saleId: sale.id, isDeleted: false } });
    expect(payments).toHaveLength(2);
    expect(payments.reduce((sum, p) => sum + p.amount.toNumber(), 0)).toBe(total);
    // Settled: nothing left to collect, so the action disappears.
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Registrar abono' })).toHaveCount(0);

    // Deleting an abono of a Pagada sale puts it back to Pendiente.
    await page.getByRole('button', { name: /^Eliminar abono/ }).first().click();
    await page.getByRole('button', { name: 'Sí, eliminar' }).click();
    await expect.poll(async () => (await db.sale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('PENDING');
  } finally {
    // Never leave the dedicated user's shift open for the shift spec.
    await closeAnyOpenShift(page);
  }
});
