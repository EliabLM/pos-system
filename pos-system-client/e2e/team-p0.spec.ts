import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());

test.afterEach(async () => {
  const stale = await db.user.findMany({ where: { email: { startsWith: 'p0-team-' }, isDeleted: false }, select: { id: true } });
  const where = { userId: { in: stale.map(({ id }) => id) } };
  await db.membership.updateMany({ where, data: { deletedAt: new Date() } });
  await db.user.updateMany({ where: { id: { in: stale.map(({ id }) => id) } }, data: { isDeleted: true, isActive: false, deletedAt: new Date() } });
});

const rowOf = (page: Page, text: string) => page.locator('tr').filter({ hasText: text });

test('P0 vendedores: el propietario crea, desactiva y elimina un vendedor sin cuenta', async ({ page }) => {
  test.setTimeout(120_000);
  const name = `Vendedor E2E ${crypto.randomUUID().slice(0, 8)}`;
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const stored = () => db.seller.findFirstOrThrow({ where: { organizationId: org.id, name } });

  await loginUI(page, OWNER);
  await page.goto('/dashboard/sellers');
  await page.getByRole('button', { name: 'Nuevo vendedor' }).click();
  await page.getByPlaceholder('Nombre del vendedor').fill(name);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(rowOf(page, name)).toBeVisible({ timeout: 20_000 });
  expect(await stored()).toMatchObject({ isActive: true, isDeleted: false, userId: null });

  await rowOf(page, name).getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('menuitem', { name: /desactivar/i }).click();
  await expect(rowOf(page, name).getByText('Inactivo')).toBeVisible({ timeout: 20_000 });
  expect(await stored()).toMatchObject({ isActive: false });

  await rowOf(page, name).getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('menuitem', { name: /eliminar/i }).click();
  await page.getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(rowOf(page, name)).toHaveCount(0, { timeout: 20_000 });
  expect(await stored()).toMatchObject({ isDeleted: true });
});

test('P0 usuarios: el propietario edita a un administrador, cambia su contraseña, lo desactiva, lo activa y lo elimina', async ({ page }) => {
  test.setTimeout(180_000);
  const email = `p0-team-${crypto.randomUUID()}@pos.test`;
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const store = await db.store.findFirstOrThrow({ where: { organizationId: org.id, name: 'Store Central', isDeleted: false } });
  const user = await db.user.create({ data: { email, name: 'Equipo E2E', emailVerified: true } });
  await db.membership.create({
    data: { userId: user.id, organizationId: org.id, role: 'ADMIN', defaultStoreId: store.id },
  });
  const stored = () => db.user.findUniqueOrThrow({ where: { id: user.id } });
  const membership = () => db.membership.findFirstOrThrow({ where: { userId: user.id } });

  await loginUI(page, OWNER);
  await page.goto('/dashboard/users');
  await page.getByRole('button', { name: /mostrar u ocultar filtros/i }).click();
  await page.getByLabel('Buscar').fill(email);
  const row = rowOf(page, email);
  await expect(row).toBeVisible();
  const openMenu = async () => {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 30_000 });
    await row.locator('button[aria-label="Abrir menú de acciones"]').click();
  };

  await openMenu();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByPlaceholder('Juan Pérez').fill('Equipo E2E Editado');
  await sheet.locator('input[name="password"]').fill('Nueva#Clave2026');
  await sheet.locator('input[name="confirmPassword"]').fill('Nueva#Clave2026');
  await sheet.getByRole('button', { name: 'Actualizar usuario' }).click();
  await expect(rowOf(page, email).getByText('Equipo E2E Editado')).toBeVisible({ timeout: 45_000 });
  const edited = await stored();
  expect(edited.name).toBe('Equipo E2E Editado');
  expect(edited.passwordChangedAt).not.toBeNull();

  await openMenu();
  await page.getByRole('menuitem', { name: 'Desactivar' }).click();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await expect.poll(async () => (await stored()).isActive).toBe(false);
  await expect(page.locator('.swal2-container')).toHaveCount(0);
  await expect(row.getByText('Inactivo')).toBeVisible();

  await openMenu();
  await page.getByRole('menuitem', { name: 'Activar' }).click();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await expect.poll(async () => (await stored()).isActive).toBe(true);
  await expect(page.locator('.swal2-container')).toHaveCount(0);
  await expect(row.getByText('Activo', { exact: true })).toBeVisible();

  await openMenu();
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();
  await page.getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(rowOf(page, email)).toHaveCount(0);
  expect((await membership()).deletedAt).not.toBeNull();
  expect((await stored()).isDeleted).toBe(true);
});
