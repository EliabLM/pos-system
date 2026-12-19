import { expect, test, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const STAMP = Date.now();
const PREFIX = `E2E-576 ${STAMP}`;

test.afterAll(async () => {
  const categories = await db.expenseCategory.findMany({ where: { name: { startsWith: PREFIX } }, select: { id: true } });
  const ids = categories.map(({ id }) => id);
  const expenses = await db.expense.findMany({ where: { categoryId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetId: { in: [...ids, ...expenses.map(({ id }) => id)] } } });
  await db.expense.deleteMany({ where: { categoryId: { in: ids } } });
  await db.expenseCategory.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});

const openCategories = async (page: Page) => {
  await page.goto('/dashboard/expenses');
  await page.getByRole('button', { name: 'Categorías' }).click();
  const dialog = page.getByRole('dialog', { name: 'Categorías de gasto' });
  await expect(dialog).toBeVisible();
  return dialog;
};

const addCategory = async (page: Page, name: string) => {
  const dialog = page.getByRole('dialog', { name: 'Categorías de gasto' });
  await dialog.getByLabel('Nueva categoría').fill(name);
  await dialog.getByRole('button', { name: 'Agregar' }).click();
  await expect(dialog.getByTestId('expense-category-row').filter({ hasText: name })).toBeVisible();
};

const eventsOf = async (name: string) => {
  const category = await db.expenseCategory.findFirstOrThrow({ where: { name } });
  const logs = await db.auditLog.findMany({ where: { targetId: category.id }, orderBy: { createdAt: 'asc' } });
  return logs.map((row) => (row.metadata as { event: string }).event);
};

test('P0 — el propietario agrega, renombra, desactiva y activa una categoría, y borra solo la que no tiene gastos', async ({ page }) => {
  const first = `${PREFIX} Empaques`;
  const renamed = `${PREFIX} Bolsas`;
  const empty = `${PREFIX} Vacía`;
  const note = `${PREFIX} nota`;
  await loginUI(page, OWNER);
  const dialog = await openCategories(page);
  const row = (name: string) => dialog.getByTestId('expense-category-row').filter({ hasText: name });

  await addCategory(page, first);
  await dialog.getByLabel('Nueva categoría').fill(first.toUpperCase());
  await dialog.getByRole('button', { name: 'Agregar' }).click();
  await expect(dialog.getByText('Ya existe una categoría de gasto con ese nombre')).toBeVisible();
  await dialog.getByLabel('Nueva categoría').fill('');
  await addCategory(page, empty);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Registrar gasto' }).click();
  const record = page.getByRole('dialog', { name: 'Registrar gasto' });
  await record.getByLabel('Monto').fill('15000');
  await record.getByRole('combobox', { name: 'Categoría' }).click();
  await page.getByRole('option', { name: first }).click();
  await record.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await record.getByLabel('Nota (opcional)').fill(note);
  await record.getByRole('button', { name: 'Registrar gasto' }).click();
  await expect(record).toBeHidden();
  await expect(page.getByTestId('expense-row').filter({ hasText: note })).toContainText(first);

  await page.getByRole('button', { name: 'Categorías' }).click();
  await row(first).getByRole('button', { name: `Renombrar ${first}` }).click();
  await dialog.getByLabel(`Nuevo nombre de ${first}`).fill(renamed);
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(row(renamed)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('expense-row').filter({ hasText: note })).toContainText(renamed);

  await page.getByRole('button', { name: 'Categorías' }).click();
  await row(renamed).getByRole('button', { name: `Desactivar ${renamed}` }).click();
  await expect(row(renamed)).toContainText('Desactivada');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('expense-row').filter({ hasText: note })).toContainText(renamed);
  await page.getByRole('button', { name: 'Registrar gasto' }).click();
  await record.getByRole('combobox', { name: 'Categoría' }).click();
  await expect(page.getByRole('option', { name: renamed })).toHaveCount(0);
  await expect(page.getByRole('option', { name: empty })).toBeVisible();
  await page.keyboard.press('Escape');
  await record.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Categorías' }).click();
  await row(renamed).getByRole('button', { name: `Borrar ${renamed}` }).click();
  await row(renamed).getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(row(renamed)).toContainText('tiene 1 gasto y no se puede borrar');
  await expect(row(renamed)).toContainText('Desactívala');
  await expect(row(renamed)).toBeVisible();

  await row(renamed).getByRole('button', { name: `Activar ${renamed}` }).click();
  await expect(row(renamed)).not.toContainText('Desactivada');
  await row(empty).getByRole('button', { name: `Borrar ${empty}` }).click();
  await row(empty).getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(row(empty)).toHaveCount(0);

  expect(await eventsOf(renamed)).toEqual(['expense_category.created', 'expense_category.updated', 'expense_category.updated', 'expense_category.updated']);
  expect((await db.expenseCategory.findFirstOrThrow({ where: { name: empty } })).isDeleted).toBe(true);
});

test('P0 — editar un gasto con la categoría desactivada dice que la conserva', async ({ page }) => {
  const name = `${PREFIX} Retirada`;
  const note = `${PREFIX} conserva`;
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const [method, owner] = await Promise.all([
    db.paymentMethod.findFirstOrThrow({ where: { organizationId: organization.id, name: 'Efectivo', isDeleted: false } }),
    db.user.findFirstOrThrow({ where: { email: OWNER.email } }),
  ]);
  const category = await db.expenseCategory.create({ data: { organizationId: organization.id, name, isActive: false } });
  await db.expense.create({
    data: {
      organizationId: organization.id,
      expenseDate: new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}T00:00:00.000Z`),
      categoryId: category.id,
      paymentMethodId: method.id,
      amount: 4_000,
      notes: note,
      createdById: owner.id,
    },
  });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/expenses');

  const row = page.getByTestId('expense-row').filter({ hasText: note });
  await row.getByRole('button', { name: 'Acciones del gasto' }).click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar gasto' });
  await expect(dialog).toContainText('Esta categoría está desactivada. El gasto la conserva mientras no la cambies.');
});

test.describe('en el celular', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('P0 — el diálogo de categorías cabe en la pantalla y se maneja con el dedo', async ({ page }) => {
    const name = `${PREFIX} Celular`;
    await loginUI(page, OWNER);
    const dialog = await openCategories(page);
    await addCategory(page, name);

    const box = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, overflow: element.scrollWidth - element.clientWidth, width: window.innerWidth };
    });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(box.width);
    expect(box.overflow).toBeLessThanOrEqual(0);
    const row = dialog.getByTestId('expense-category-row').filter({ hasText: name });
    await row.getByRole('button', { name: `Desactivar ${name}` }).click();
    await expect(row).toContainText('Desactivada');
    await row.getByRole('button', { name: `Borrar ${name}` }).click();
    await row.getByRole('button', { name: 'Sí, borrar' }).click();
    await expect(row).toHaveCount(0);
  });
});
