import { expect, test, type Page } from '@playwright/test';
import { businessDayKey } from '@pos/core/business-day';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const NOTE = `Arriendo E2E ${Date.now()}`;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const shown = (amount: number) => money.format(amount).replace(/\s/g, ' ');
const totalText = async (page: Page) => ((await page.getByTestId('expenses-total').textContent()) ?? '').replace(/\s/g, ' ');

test.afterAll(async () => {
  const created = await db.expense.findMany({ where: { notes: NOTE }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'expense', targetId: { in: created.map(({ id }) => id) } } });
  await db.expense.deleteMany({ where: { notes: NOTE } });
  await db.$disconnect();
});

test('P0 — el propietario registra un gasto de hoy y lo ve en la lista con el total', async ({ page }) => {
  const today = businessDayKey(new Date());
  const { id: organizationId } = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const before = await db.expense.aggregate({
    where: { organizationId, isDeleted: false, expenseDate: new Date(`${today}T00:00:00.000Z`) },
    _sum: { amount: true },
  });
  const previous = before._sum.amount?.toNumber() ?? 0;

  await loginUI(page, OWNER);
  await page.getByRole('link', { name: /^Gastos/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/expenses$/);
  await expect(page.getByText('Total de hoy')).toBeVisible();
  await expect.poll(() => totalText(page)).toBe(shown(previous));

  await page.getByRole('button', { name: 'Registrar gasto' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar gasto' });
  await expect(dialog.getByLabel('Fecha')).toHaveValue(today);
  await dialog.getByLabel('Monto').fill('45000');
  await dialog.getByRole('combobox', { name: 'Categoría' }).click();
  await page.getByRole('option', { name: 'Arriendo' }).click();
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Tienda' })).toHaveText('Todo el negocio');
  await dialog.getByLabel('Nota (opcional)').fill(NOTE);
  await dialog.getByRole('button', { name: 'Registrar gasto' }).click();

  await expect(dialog).toBeHidden();
  const row = page.getByTestId('expense-row').filter({ hasText: NOTE });
  await expect(row).toBeVisible();
  for (const cell of ['Arriendo', 'Efectivo', 'Todo el negocio']) await expect(row).toContainText(cell);
  await expect.poll(() => totalText(page)).toBe(shown(previous + 45_000));

  const saved = await db.expense.findFirstOrThrow({
    where: { notes: NOTE },
    include: { createdBy: { select: { email: true } }, category: { select: { name: true } } },
  });
  expect(saved).toMatchObject({ organizationId, storeId: null, createdBy: { email: OWNER.email }, category: { name: 'Arriendo' } });
  expect(saved.amount.toNumber()).toBe(45_000);
  expect(saved.expenseDate.toISOString().slice(0, 10)).toBe(today);
  expect(await db.auditLog.count({ where: { targetType: 'expense', targetId: saved.id } })).toBe(1);
});

test('P0 — el administrador no ve Gastos en el menú', async ({ page }) => {
  await loginUI(page, ADMIN);
  await expect(page.getByRole('link', { name: 'Ventas', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Gastos/ })).toHaveCount(0);
});
