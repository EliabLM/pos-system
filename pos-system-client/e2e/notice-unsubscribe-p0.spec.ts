import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { noticeUnsubscribeToken } from '@pos/core/notice-unsubscribe';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const LABEL = 'Avisarme por correo de lo que debo y lo que me deben';

const membershipOf = async (email: string) => {
  const user = await db.user.findFirstOrThrow({ where: { email, isDeleted: false }, select: { id: true } });
  return db.membership.findFirstOrThrow({
    where: { userId: user.id, deletedAt: null },
    include: { organization: { select: { name: true } } },
  });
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

const link = (token: string) => `/avisos/apagar?token=${encodeURIComponent(token)}`;

const fitsTheScreen = async (page: Page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
};

test('P0 apagar el aviso desde el correo: abrir el enlace no cambia nada y el botón lo apaga', async ({ page }) => {
  const membership = await membershipOf(OWNER.email);
  const token = noticeUnsubscribeToken(membership.userId, membership.organizationId);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(link(token));
  await expect(page.getByRole('heading', { name: '¿Dejar de recibir el aviso de vencimientos?' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(membership.organization.name).first()).toBeVisible();
  await expect(page.getByText('Es el aviso de lo que debes y lo que te deben en')).toBeVisible();
  await expect(page.getByText('Se apaga todo: cuentas por pagar, préstamos y ventas a crédito')).toBeVisible();
  await expect(page.getByText('Solo se apaga el tuyo; los demás propietarios lo siguen recibiendo.')).toBeVisible();
  await fitsTheScreen(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Apagar el aviso' })).toBeVisible({ timeout: 15_000 });
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(true);

  await page.getByRole('button', { name: 'Apagar el aviso' }).click();
  await expect(page.getByRole('heading', { name: 'Apagaste el aviso' })).toBeVisible();
  await expect(page.getByText(`Ya no te llega el aviso de vencimientos de ${membership.organization.name}.`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a Mi perfil' })).toHaveAttribute('href', '/dashboard/profile');
  await fitsTheScreen(page);
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(false);

  const logged = await db.auditLog.findMany({
    where: { actorUserId: membership.userId, metadata: { path: ['event'], equals: 'notice_preference.updated' } },
  });
  expect(logged.map((row) => row.newValues)).toEqual([{ dueNoticeEnabled: false }]);

  await page.setViewportSize({ width: 1366, height: 768 });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/profile');
  await expect(page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL })).not.toBeChecked();
});

test('P0 apagar el aviso desde el correo: un enlace alterado no sirve, no dice de quién es y no apaga nada', async ({ page }) => {
  await restore();
  const membership = await membershipOf(OWNER.email);
  const token = noticeUnsubscribeToken(membership.userId, membership.organizationId);
  const altered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;

  for (const bad of [altered, 'no-es-un-enlace']) {
    await page.goto(link(bad));
    await expect(page.getByRole('heading', { name: 'Este enlace no sirve' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(membership.organization.name)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Entrar a POS' })).toHaveAttribute('href', '/dashboard');
  }
  await page.goto('/avisos/apagar');
  await expect(page.getByRole('heading', { name: 'Este enlace no sirve' })).toBeVisible({ timeout: 15_000 });
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(true);
});

test('P0 apagar el aviso desde el correo: si no se puede apagar lo dice y deja intentarlo otra vez', async ({ page }) => {
  await restore();
  const membership = await membershipOf(OWNER.email);
  await page.goto(link(noticeUnsubscribeToken(membership.userId, membership.organizationId)));
  await expect(page.getByRole('button', { name: 'Apagar el aviso' })).toBeVisible({ timeout: 15_000 });
  await page.route('**/api/v1/notice-unsubscribe', async (route) => {
    if (route.request().method() === 'POST') await route.abort('failed');
    else await route.continue();
  });
  await page.getByRole('button', { name: 'Apagar el aviso' }).click();
  await expect(page.getByText('No pudimos apagar el aviso. Revisa tu conexión e inténtalo otra vez.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apagar el aviso' })).toBeEnabled();
  expect((await membershipOf(OWNER.email)).dueNoticeEnabled).toBe(true);
});
