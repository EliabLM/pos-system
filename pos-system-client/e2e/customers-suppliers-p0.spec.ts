import { expect, test, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const STAMP = Date.now();
const CUSTOMER = `E2E675 ${STAMP}`;
const SUPPLIER = `E2E675 Proveedor ${STAMP}`;

test.afterAll(async () => {
  const customers = await db.customer.findMany({ where: { firstName: CUSTOMER }, select: { id: true } });
  const suppliers = await db.supplier.findMany({ where: { name: { startsWith: SUPPLIER } }, select: { id: true } });
  const ids = [...customers, ...suppliers].map(({ id }) => id);
  await db.auditLog.deleteMany({ where: { targetId: { in: ids } } });
  await db.customer.deleteMany({ where: { id: { in: customers.map(({ id }) => id) } } });
  await db.supplier.deleteMany({ where: { id: { in: suppliers.map(({ id }) => id) } } });
  await db.$disconnect();
});

const rowOf = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text });

const openMenu = async (page: Page, text: string, action: string) => {
  await rowOf(page, text).getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
};

const confirm = async (page: Page, button: string) => {
  await page.getByRole('button', { name: button, exact: true }).click();
};

test('P0 — el propietario crea, edita, desactiva, reactiva y elimina un cliente por la API', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/customers');

  await page.getByRole('button', { name: 'Crear nuevo cliente' }).click();
  const form = page.getByRole('dialog', { name: 'Nuevo cliente' });
  await form.getByPlaceholder('Juan', { exact: true }).fill(CUSTOMER);
  await form.getByPlaceholder('Pérez', { exact: true }).fill('Prueba');
  await form.getByPlaceholder('Bogotá', { exact: true }).fill('Cali');
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cliente creado exitosamente')).toBeVisible();
  await expect(rowOf(page, CUSTOMER)).toBeVisible();

  const created = await db.customer.findFirstOrThrow({ where: { firstName: CUSTOMER } });
  expect(created).toMatchObject({ lastName: 'Prueba', city: 'Cali', isActive: true, isDeleted: false });

  await openMenu(page, CUSTOMER, 'Editar');
  const edit = page.getByRole('dialog', { name: 'Actualizar cliente' });
  await edit.getByPlaceholder('Bogotá', { exact: true }).fill('Medellín');
  await edit.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cliente actualizado exitosamente')).toBeVisible();
  await expect.poll(async () => (await db.customer.findUniqueOrThrow({ where: { id: created.id } })).city).toBe('Medellín');

  await openMenu(page, CUSTOMER, 'Desactivar');
  await confirm(page, 'Aceptar');
  await expect(page.getByText('Cliente desactivado exitosamente')).toBeVisible();
  await expect(rowOf(page, CUSTOMER)).toContainText('Inactivo');
  await expect.poll(async () => (await db.customer.findUniqueOrThrow({ where: { id: created.id } })).isActive).toBe(false);

  await openMenu(page, CUSTOMER, 'Activar');
  await confirm(page, 'Aceptar');
  await expect(page.getByText('Cliente activado exitosamente')).toBeVisible();
  await expect(rowOf(page, CUSTOMER)).toContainText('Activo');
  await expect.poll(async () => (await db.customer.findUniqueOrThrow({ where: { id: created.id } })).isActive).toBe(true);

  await openMenu(page, CUSTOMER, 'Ver detalles');
  const detail = page.getByRole('dialog');
  await expect(detail.getByText('Estadísticas de Compras')).toBeVisible();
  await expect(detail.getByText('No hay compras registradas')).toBeVisible();
  await page.keyboard.press('Escape');

  await openMenu(page, CUSTOMER, 'Eliminar');
  await confirm(page, 'Sí, eliminar');
  await expect(page.getByText('Cliente eliminado exitosamente')).toBeVisible();
  await expect(rowOf(page, CUSTOMER)).toHaveCount(0);
  expect((await db.customer.findUniqueOrThrow({ where: { id: created.id } })).isDeleted).toBe(true);

  const events = await db.auditLog.findMany({ where: { targetId: created.id }, orderBy: { createdAt: 'asc' } });
  expect(events.map((row) => (row.metadata as { event: string }).event)).toEqual([
    'customer.created',
    'customer.updated',
    'customer.updated',
    'customer.updated',
    'customer.deleted',
  ]);
  expect(events.map((row) => (row.metadata as { channel: string }).channel)).toEqual(Array(5).fill('WEB'));
});

test('P0 — el propietario crea, edita, desactiva y elimina un proveedor, y ve su historial vacío', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/suppliers');

  await page.getByRole('button', { name: /Crear nuevo proveedor|Nuevo proveedor/ }).click();
  const form = page.getByRole('dialog');
  await form.getByPlaceholder('Distribuidora ABC S.A.S.').fill(SUPPLIER);
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Proveedor creado exitosamente')).toBeVisible();
  await expect(rowOf(page, SUPPLIER)).toBeVisible();

  const created = await db.supplier.findFirstOrThrow({ where: { name: SUPPLIER } });
  expect(created).toMatchObject({ isActive: true, isDeleted: false });

  await openMenu(page, SUPPLIER, 'Ver detalles');
  await expect(page.getByRole('dialog').getByText('No hay compras registradas')).toBeVisible();
  await page.keyboard.press('Escape');

  await openMenu(page, SUPPLIER, 'Desactivar');
  await confirm(page, 'Aceptar');
  await expect(page.getByText('Proveedor desactivado exitosamente')).toBeVisible();
  await expect(rowOf(page, SUPPLIER)).toContainText('Inactivo');
  await expect.poll(async () => (await db.supplier.findUniqueOrThrow({ where: { id: created.id } })).isActive).toBe(false);

  await openMenu(page, SUPPLIER, 'Eliminar');
  await confirm(page, 'Sí, eliminar');
  await expect(page.getByText('Proveedor eliminado exitosamente')).toBeVisible();
  expect((await db.supplier.findUniqueOrThrow({ where: { id: created.id } })).isDeleted).toBe(true);
});
