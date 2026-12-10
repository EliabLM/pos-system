import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, TURNO, loginUI } from './fixtures/auth';

// Read-only verification queries: Next is the only writer during the tests.
const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());
test.describe.configure({ mode: 'serial' });

async function closeAnyOpenShift(page: Page): Promise<void> {
  await page.goto('/dashboard/shifts');
  const main = page.getByRole('main');
  const finish = page.getByRole('button', { name: 'Terminar cierre' });
  const openCard = main.getByText('Turno abierto', { exact: true });
  // A previous run may have left it open or already counted.
  await expect(openCard.or(finish).or(main.getByText('Abrir turno').first())).toBeVisible();
  if (await finish.isVisible()) {
    await finish.click();
  } else if (await openCard.isVisible()) {
    await page.getByRole('button', { name: 'Cerrar turno' }).click();
    await page.getByLabel('Efectivo contado').fill('0');
    await page.getByRole('button', { name: 'Registrar conteo' }).click();
  } else {
    return;
  }
  const note = page.getByLabel('Nota del descuadre');
  await expect(note).toBeVisible();
  await note.fill('Limpieza de reintento');
  await page.getByRole('button', { name: 'Cerrar turno' }).last().click();
  await expect(page.getByText('Reporte de cierre')).toBeVisible();
}

async function openShift(page: Page, base: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Seleccionar caja' }).click();
  await page.getByRole('option', { name: /Caja turnos/ }).click();
  // The base starts empty: the last close is only a reference (#305).
  await expect(page.getByLabel('Base inicial')).toHaveValue('');
  await page.getByLabel('Base inicial').fill(base);
  await page.getByRole('button', { name: 'Abrir turno' }).click();
  await expect(page.getByRole('main').getByText('Turno abierto', { exact: true })).toBeVisible();
}

async function quickCashSaleOfProductA(page: Page): Promise<void> {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Venta Rápida' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('combobox', { name: 'Buscar producto para filtrar' }).fill('Producto A');
  await page.getByRole('option', { name: /Producto A/ }).first().click();
  await expect(page.getByText('Resumen de Totales')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar Venta' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('P0 turno: abrir, vender, cerrar con descuadre y nota, y ver el reporte', async ({ page }) => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const shiftUser = await db.user.findFirstOrThrow({ where: { email: TURNO.email, isDeleted: false } });
  const product = await db.product.findFirstOrThrow({
    where: { organizationId: org.id, sku: 'SKU001', isDeleted: false },
  });
  const startedAt = new Date();

  await loginUI(page, TURNO);
  // A failed previous run may have left this dedicated user's shift open.
  await closeAnyOpenShift(page);

  await page.goto('/dashboard/shifts');
  await openShift(page, '100000');
  await quickCashSaleOfProductA(page);

  // Retiro with a reason: it lowers the expected cash.
  await page.goto('/dashboard/shifts');
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  const movementDialog = page.getByRole('dialog');
  await movementDialog.getByLabel('Monto').fill('2000');
  await movementDialog.getByLabel('Motivo').fill('Llevar a la caja fuerte');
  await movementDialog.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByTestId('shift-movements').getByText('Llevar a la caja fuerte')).toBeVisible();

  // Blind count: expected cash (base + cash sale - retiro) is revealed only after counting.
  const expected = 100_000 + product.salePrice.toNumber() - 2000;
  const counted = expected - 500;
  await page.goto('/dashboard/shifts');
  await page.getByRole('button', { name: 'Cerrar turno' }).click();
  await page.getByLabel('Efectivo contado').fill(String(counted));
  await page.getByRole('button', { name: 'Registrar conteo' }).click();
  await expect(page.getByText('Efectivo esperado', { exact: true })).toBeVisible();
  await expect(page.getByText(/105\.500,00/)).toBeVisible();

  // The count is fixed (#307): leaving the dialog keeps it and only the note is left.
  await page.getByRole('button', { name: 'Cerrar más tarde' }).click();
  await expect(page.getByRole('main').getByText('Turno en cierre', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Registrar', exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Terminar cierre' }).click();
  await expect(page.getByLabel('Efectivo contado')).toHaveCount(0);
  await expect(page.getByText(/105\.500,00/)).toBeVisible();
  await page.getByLabel('Nota del descuadre').fill('Faltante de 500 en el conteo');
  await page.getByRole('button', { name: 'Cerrar turno' }).last().click();

  await expect(page.getByText('Reporte de cierre')).toBeVisible();
  const report = page.getByTestId('shift-report');
  await expect(report.getByText(/105\.500,00/)).toBeVisible();
  await expect(report.getByText(/Faltante: \$ 500,00/)).toBeVisible();
  await expect(report.getByText('Faltante de 500 en el conteo')).toBeVisible();
  await expect(report.getByText('Retiro', { exact: true })).toBeVisible();
  await expect(report.getByText('Llevar a la caja fuerte')).toBeVisible();
  await expect(report.getByText('Número de ventas')).toBeVisible();

  const shift = await db.cashShift.findFirstOrThrow({
    where: {
      organizationId: org.id,
      openedById: shiftUser.id,
      status: 'CLOSED',
      closedAt: { gte: startedAt },
    },
    orderBy: { closedAt: 'desc' },
  });
  expect(shift.countedCash?.toNumber()).toBe(counted);
  expect(shift.expectedCash?.toNumber()).toBe(expected);
  expect(shift.difference?.toNumber()).toBe(-500);
  expect(shift.closingNote).toBe('Faltante de 500 en el conteo');

  const sale = await db.sale.findFirstOrThrow({
    where: { organizationId: org.id, shiftId: shift.id, createdAt: { gte: startedAt } },
    include: { salePayments: true },
  });
  expect(sale.userId).toBe(shiftUser.id);
  expect(sale.salePayments).toHaveLength(1);
  expect(sale.salePayments[0].shiftId).toBe(shift.id);

  // The OWNER sees the shift in the day view of the caja and opens its report.
  await page.context().clearCookies();
  await loginUI(page, OWNER);
  await page.goto('/dashboard/shifts');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
  await page.getByLabel('Día').fill(today);
  await expect(page.getByText('Turnos del día')).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: shiftUser.name }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Ver reporte' }).click();
  await expect(page.getByTestId('shift-report').getByText('Llevar a la caja fuerte')).toBeVisible();
});
