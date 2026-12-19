import { expect, test, type Page } from '@playwright/test';
import { businessDayKey } from '@pos/core/business-day';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const NOTE = `Arriendo E2E ${Date.now()}`;
const PREFIX = `E2E-574 ${Date.now()}`;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const shown = (amount: number) => money.format(amount).replace(/\s/g, ' ');
const totalText = async (page: Page) => ((await page.getByTestId('expenses-total').textContent()) ?? '').replace(/\s/g, ' ');

test.afterAll(async () => {
  const where = { OR: [{ notes: NOTE }, { notes: { startsWith: PREFIX } }] };
  const created = await db.expense.findMany({ where, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'expense', targetId: { in: created.map(({ id }) => id) } } });
  await db.expense.deleteMany({ where });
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

const seedExpense = async (notes: string, amount: number) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const [category, method, owner] = await Promise.all([
    db.expenseCategory.findFirstOrThrow({ where: { organizationId: organization.id, name: 'Arriendo' } }),
    db.paymentMethod.findFirstOrThrow({ where: { organizationId: organization.id, name: 'Efectivo', isDeleted: false } }),
    db.user.findFirstOrThrow({ where: { email: OWNER.email } }),
  ]);
  return db.expense.create({
    data: {
      organizationId: organization.id,
      expenseDate: new Date(`${businessDayKey(new Date())}T00:00:00.000Z`),
      categoryId: category.id,
      paymentMethodId: method.id,
      amount,
      notes,
      createdById: owner.id,
    },
  });
};

const auditEvents = async (targetId: string) =>
  (await db.auditLog.findMany({ where: { targetId }, orderBy: { createdAt: 'asc' } })).map(
    (row) => (row.metadata as { event: string }).event,
  );

test('P0 — el propietario edita un gasto en el PC desde el menú de la fila y el total se corrige', async ({ page }) => {
  const notes = `${PREFIX} editar`;
  const seeded = await seedExpense(notes, 20_000);
  await loginUI(page, OWNER);
  await page.goto('/dashboard/expenses');
  const row = page.getByTestId('expense-row').filter({ hasText: notes });
  await expect(row).toBeVisible();
  const previous = ((await db.expense.aggregate({
    where: { organizationId: seeded.organizationId, isDeleted: false, expenseDate: seeded.expenseDate },
    _sum: { amount: true },
  }))._sum.amount?.toNumber() ?? 0);

  await row.getByRole('button', { name: 'Acciones del gasto' }).click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar gasto' });
  await expect(dialog.getByLabel('Monto')).toHaveValue('$20.000');
  await expect(dialog.getByRole('button', { name: 'Borrar' })).toBeVisible();
  await dialog.getByLabel('Monto').fill('35000');
  await dialog.getByLabel('Nota (opcional)').fill(`${notes} corregido`);
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('expense-row').filter({ hasText: `${notes} corregido` })).toContainText(shown(35_000));
  await expect.poll(() => totalText(page)).toBe(shown(previous + 15_000));
  const saved = await db.expense.findUniqueOrThrow({ where: { id: seeded.id } });
  expect(saved.amount.toNumber()).toBe(35_000);
  expect(await auditEvents(seeded.id)).toEqual(['expense.updated']);
});

test('P0 — el propietario borra un gasto desde el menú de la fila: pide confirmación y el registro queda en la base', async ({ page }) => {
  const notes = `${PREFIX} borrar`;
  const seeded = await seedExpense(notes, 12_000);
  await loginUI(page, OWNER);
  await page.goto('/dashboard/expenses');
  const row = page.getByTestId('expense-row').filter({ hasText: notes });
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Acciones del gasto' }).click();
  await page.getByRole('menuitem', { name: 'Borrar' }).click();
  const confirm = page.getByRole('dialog', { name: '¿Borrar este gasto?' });
  await expect(confirm).toContainText('queda en la Auditoría');
  await confirm.getByRole('button', { name: 'Cancelar' }).click();
  await expect(row).toBeVisible();
  expect((await db.expense.findUniqueOrThrow({ where: { id: seeded.id } })).isDeleted).toBe(false);

  await row.getByRole('button', { name: 'Acciones del gasto' }).click();
  await page.getByRole('menuitem', { name: 'Borrar' }).click();
  await confirm.getByRole('button', { name: 'Borrar gasto' }).click();

  await expect(confirm).toBeHidden();
  await expect(page.getByTestId('expense-row').filter({ hasText: notes })).toHaveCount(0);
  const gone = await db.expense.findUniqueOrThrow({ where: { id: seeded.id } });
  expect(gone.isDeleted).toBe(true);
  expect(gone.amount.toNumber()).toBe(12_000);
  expect(await auditEvents(seeded.id)).toEqual(['expense.deleted']);
});

test.describe('en el celular', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('P0 — se toca la tarjeta para editar y Borrar está dentro de Editar', async ({ page }) => {
    const notes = `${PREFIX} celular`;
    const seeded = await seedExpense(notes, 8_000);
    await loginUI(page, OWNER);
    await page.goto('/dashboard/expenses');
    const card = page.getByTestId('expense-card').filter({ hasText: notes });
    await expect(card).toBeVisible();
    await expect(page.getByRole('button', { name: 'Acciones del gasto' })).toHaveCount(0);

    await card.click();
    const dialog = page.getByRole('dialog', { name: 'Editar gasto' });
    await dialog.getByLabel('Monto').fill('9000');
    await dialog.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('expense-card').filter({ hasText: notes })).toContainText(shown(9_000));

    await page.getByTestId('expense-card').filter({ hasText: notes }).click();
    await dialog.getByRole('button', { name: 'Borrar' }).click();
    const confirm = page.getByRole('dialog', { name: '¿Borrar este gasto?' });
    await confirm.getByRole('button', { name: 'Borrar gasto' }).click();

    await expect(confirm).toBeHidden();
    await expect(page.getByTestId('expense-card').filter({ hasText: notes })).toHaveCount(0);
    expect(await auditEvents(seeded.id)).toEqual(['expense.updated', 'expense.deleted']);
  });
});
