import { expect, test, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const PREFIX = `E2E-575 ${Date.now()}`;
const RETIRED = `Retirada ${Date.now()}`;
const FIRST = '2025-02-03';
const LAST = '2025-02-05';
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const shown = (amount: number) => money.format(amount).replace(/\s/g, ' ');
const totalText = async (page: Page) => ((await page.getByTestId('expenses-total').textContent()) ?? '').replace(/\s/g, ' ');
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

test.afterAll(async () => {
  const where = { notes: { startsWith: PREFIX } };
  const created = await db.expense.findMany({ where, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'expense', targetId: { in: created.map(({ id }) => id) } } });
  await db.expense.deleteMany({ where });
  await db.expenseCategory.deleteMany({ where: { name: RETIRED } });
  await db.$disconnect();
});

test('P0 — el propietario filtra los gastos por fechas, categoría y tienda y ve el total de lo filtrado', async ({ page }) => {
  const { id: organizationId } = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const { id: createdById } = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const rent = await db.expenseCategory.findFirstOrThrow({ where: { organizationId, name: 'Arriendo', isDeleted: false } });
  const retired = await db.expenseCategory.create({ data: { organizationId, name: RETIRED, isActive: false } });
  const store = await db.store.findFirstOrThrow({ where: { organizationId, isDeleted: false }, orderBy: { createdAt: 'asc' } });
  const method = await db.paymentMethod.findFirstOrThrow({ where: { organizationId, isDeleted: false, isActive: true, type: 'CASH' } });
  const make = (expenseDate: string, amount: number, categoryId: string, storeId: string | null, tag: string) =>
    db.expense.create({
      data: { organizationId, expenseDate: day(expenseDate), amount, categoryId, paymentMethodId: method.id, storeId, createdById, notes: `${PREFIX} ${tag}` },
    });
  await make(FIRST, 1_000, rent.id, null, 'general');
  await make(FIRST, 20_000, rent.id, store.id, 'tienda');
  await make(LAST, 300_000, retired.id, null, 'vieja');
  await make('2025-02-10', 4_000_000, rent.id, null, 'fuera del rango');

  await loginUI(page, OWNER);
  await page.goto('/dashboard/expenses');
  await expect(page.getByText('Total de hoy')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quitar filtros' })).toHaveCount(0);

  const filters = page.getByTestId('expense-filters');
  await filters.getByLabel('Desde').fill(FIRST);
  await filters.getByLabel('Hasta').fill(LAST);
  await expect(page).toHaveURL(new RegExp(`from=${FIRST}&to=${LAST}`));
  await expect(page.getByText('Total de lo filtrado')).toBeVisible();
  await expect.poll(() => totalText(page)).toBe(shown(321_000));
  await expect(page.getByTestId('expense-row')).toHaveCount(3);

  await filters.getByRole('combobox', { name: 'Tienda' }).click();
  await page.getByRole('option', { name: 'Todo el negocio (sin tienda)' }).click();
  await expect(page).toHaveURL(/store=none/);
  await expect.poll(() => totalText(page)).toBe(shown(301_000));
  await expect(page.getByTestId('expense-row')).toHaveCount(2);

  await filters.getByRole('combobox', { name: 'Categoría' }).click();
  await page.getByRole('option', { name: `${RETIRED} (desactivada)` }).click();
  await expect.poll(() => totalText(page)).toBe(shown(300_000));
  await expect(page.getByTestId('expense-row')).toHaveCount(1);
  await expect(page.getByTestId('expense-row')).toContainText(RETIRED);

  await page.reload();
  await expect(page.getByText('Total de lo filtrado')).toBeVisible();
  await expect.poll(() => totalText(page)).toBe(shown(300_000));
  await expect(filters.getByRole('combobox', { name: 'Tienda' })).toHaveText('Todo el negocio (sin tienda)');

  await filters.getByRole('combobox', { name: 'Categoría' }).click();
  await page.getByRole('option', { name: 'Todas las categorías' }).click();
  await filters.getByRole('combobox', { name: 'Tienda' }).click();
  await page.getByRole('option', { name: store.name, exact: true }).click();
  await expect.poll(() => totalText(page)).toBe(shown(20_000));

  await page.getByRole('button', { name: 'Quitar filtros' }).click();
  await expect(page).toHaveURL(/\/dashboard\/expenses$/);
  await expect(page.getByText('Total de hoy')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quitar filtros' })).toHaveCount(0);
});

test('P0 — en el celular los filtros caben en la pantalla', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await loginUI(page, OWNER);
  await page.goto(`/dashboard/expenses?from=${FIRST}&to=${LAST}`);
  await expect(page.getByText('Total de lo filtrado')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByTestId('expense-filters').getByRole('combobox', { name: 'Tienda' })).toBeVisible();
});
