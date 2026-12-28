import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const LABEL = 'Avisarme por correo de lo que debo y lo que me deben';

const membershipOf = async (email: string) => {
  const user = await db.user.findFirstOrThrow({ where: { email, isDeleted: false }, select: { id: true } });
  return db.membership.findFirstOrThrow({ where: { userId: user.id, deletedAt: null } });
};

const restore = async () => {
  const membership = await membershipOf(OWNER.email);
  await db.membership.update({ where: { id: membership.id }, data: { dueNoticeEnabled: true } });
  await db.auditLog.deleteMany({
    where: { actorUserId: membership.userId, metadata: { path: ['event'], equals: 'notice_preference.updated' } },
  });
};

test.beforeAll(restore);
test.afterAll(async () => {
  await restore();
  await db.$disconnect();
});

const openProfile = async (page: Page) => {
  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  await page.getByRole('menuitem', { name: 'Mi Perfil' }).click();
  await expect(page.getByRole('heading', { name: 'Mi perfil', level: 1 })).toBeVisible();
};

const fitsTheScreen = async (page: Page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
};

test('P0 avisos: el propietario apaga y vuelve a encender el aviso en Mi perfil y queda en la Bitácora', async ({ page }) => {
  await loginUI(page, OWNER);
  await openProfile(page);

  const section = page.getByRole('region', { name: 'Avisos' });
  const toggle = section.getByRole('switch', { name: LABEL });
  await expect(section.getByText('Se envía a')).toContainText(OWNER.email);
  await expect(toggle).toBeChecked();

  await toggle.click();
  await expect(page.getByText('Apagaste el aviso por correo. Puedes encenderlo cuando quieras.')).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(false);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL })).not.toBeChecked();

  await page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL }).click();
  await expect(page.getByText('Encendiste el aviso por correo. Te llega desde la siguiente mañana que toque.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL })).toBeChecked();
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(true);

  const logged = await db.auditLog.findMany({
    where: { actorUserId: (await membershipOf(OWNER.email)).userId, metadata: { path: ['event'], equals: 'notice_preference.updated' } },
    orderBy: { createdAt: 'asc' },
  });
  expect(logged.map((row) => row.newValues)).toEqual([{ dueNoticeEnabled: false }, { dueNoticeEnabled: true }]);
});

test('P0 avisos: si no se puede guardar el interruptor vuelve como estaba y lo dice', async ({ page }) => {
  await loginUI(page, OWNER);
  await openProfile(page);
  await page.route('**/api/v1/me/notice-preferences', async (route) => {
    if (route.request().method() === 'PATCH') await route.abort('failed');
    else await route.continue();
  });

  const section = page.getByRole('region', { name: 'Avisos' });
  const toggle = section.getByRole('switch', { name: LABEL });
  await toggle.click();
  await expect(section.getByText('No se pudo guardar el cambio')).toBeVisible();
  await expect(section.getByText('Revisa tu conexión e inténtalo otra vez. El aviso sigue encendido.')).toBeVisible();
  await expect(toggle).toBeChecked();
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(true);
});

test('P0 avisos: en el celular Mi perfil cabe en la pantalla', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/profile');
  await expect(page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL })).toBeVisible();
  await fitsTheScreen(page);
});

test('P0 avisos: el administrador ve Mi perfil sin la sección Avisos', async ({ page }) => {
  await loginUI(page, ADMIN);
  await openProfile(page);
  await expect(page.getByText('Información')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Avisos' })).toHaveCount(0);
  await expect(page.getByRole('switch')).toHaveCount(0);
});
