import { test, expect } from '@playwright/test';
import { createPrismaClient } from '../src/lib/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

// #20: los administradores entran solo por invitación. El propietario crea la invitación
// y copia el enlace; el administrador se registra con ese correo, acepta y entra como
// ADMIN de esa organización (y de ninguna otra).
// Consultas de verificación, nunca mutaciones directas: el actor de las escrituras es Next.
const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());

test('P0 invitación: el propietario invita, el administrador se registra, acepta y entra como ADMIN de esa organización', async ({ page, browser }) => {
  const email = `p0-inv-${crypto.randomUUID()}@pos.test`;

  await loginUI(page, OWNER);
  await page.goto('/dashboard/users');
  await page.getByRole('button', { name: /invitar administrador/i }).click();
  await page.getByLabel('Tienda del administrador').click();
  await page.getByRole('option', { name: 'Store Central' }).click();
  await page.getByLabel('Correo del administrador').fill(email);
  await page.getByRole('button', { name: 'Crear invitación' }).click();
  const linkInput = page.getByLabel('Enlace de invitación');
  await expect(linkInput).toBeVisible();
  const link = await linkInput.inputValue();
  expect(link).toMatch(/\/invitacion\/[0-9a-f-]{36}$/);

  // El administrador abre el enlace en su propio navegador, sin sesión.
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await seller.goto(link);
  await expect(seller.getByText('Te invitaron a Pos Demo Org')).toBeVisible();
  // #89: la tienda viaja con la invitación y se muestra antes de aceptar.
  await expect(seller.getByText('para operar la tienda')).toBeVisible();
  await expect(seller.getByText('Store Central')).toBeVisible();
  await seller.getByRole('link', { name: 'Crear mi cuenta' }).click();
  await expect(seller).toHaveURL(/\/auth\/register\?invitacion=/);
  await seller.getByPlaceholder('Juan Pérez').fill('Administradora Invitada');
  await seller.getByPlaceholder('nombre@ejemplo.com').fill(email);
  await seller.locator('input[name="password"]').fill('Registro123!');
  await seller.locator('input[name="confirmPassword"]').fill('Registro123!');
  await seller.getByRole('button', { name: /crear cuenta/i }).click();
  await expect(seller.getByText('¡Cuenta creada!')).toBeVisible();
  await seller.getByRole('button', { name: 'Continuar' }).click();
  await expect(seller).toHaveURL(/\/invitacion\//);
  await seller.getByRole('button', { name: 'Aceptar invitación' }).click();
  await expect(seller).toHaveURL(/\/dashboard(\?|$)/, { timeout: 30_000 });

  // ADMIN de la organización que invitó, y solo de ella.
  const user = await db.user.findFirstOrThrow({ where: { email, isDeleted: false } });
  const memberships = await db.membership.findMany({ where: { userId: user.id, deletedAt: null } });
  expect(memberships).toHaveLength(1);
  const demo = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org' } });
  expect(memberships[0]).toMatchObject({ organizationId: demo.id, role: 'ADMIN', status: 'ACTIVE' });
  // #89: la tienda elegida al invitar queda como tienda del administrador.
  const central = await db.store.findFirstOrThrow({
    where: { organizationId: demo.id, name: 'Store Central', isDeleted: false },
  });
  expect(memberships[0].defaultStoreId).toBe(central.id);
  const sessions = await db.session.findMany({ where: { userId: user.id } });
  expect(sessions.every((s) => s.activeOrganizationId === demo.id)).toBe(true);

  // En Usuarios, el propietario ve la tienda del nuevo administrador.
  await page.goto('/dashboard/users');
  await page.getByRole('button', { name: /mostrar u ocultar filtros/i }).click();
  await page.getByLabel('Buscar').fill(email);
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row.getByText('Store Central')).toBeVisible();

  // Como ADMIN no administra usuarios (RBAC de navegación).
  await seller.goto('/dashboard/users');
  await expect(seller).toHaveURL(/\/dashboard(\?|$)/);

  // El enlace ya se usó: no sirve otra vez.
  await seller.goto(link);
  await expect(seller.getByText('Esta invitación ya no es válida')).toBeVisible();
  await sellerContext.close();
});
