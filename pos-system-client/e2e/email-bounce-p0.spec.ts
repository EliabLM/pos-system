import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();

test.describe.configure({ mode: 'serial' });

const ownerRow = () => db.user.findFirstOrThrow({ where: { email: OWNER.email, isDeleted: false }, select: { id: true } });

const stopped = async (reason: 'BOUNCE' | 'COMPLAINT' | null) => {
  const user = await ownerRow();
  await db.user.update({
    where: { id: user.id },
    data: { emailVerified: true, emailStoppedAt: reason ? new Date() : null, emailStopReason: reason },
  });
  await db.verification.deleteMany({ where: { identifier: `email-confirmation:${user.id}` } });
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id, deletedAt: null } });
  await db.membership.update({ where: { id: membership.id }, data: { dueNoticeEnabled: true } });
};

test.afterAll(async () => {
  await stopped(null);
  await db.$disconnect();
});

const reopened = { email: OWNER.email, verified: false, sent: true, available: true, needsConfirmation: true, stoppedBy: null };

const fitsTheScreen = async (page: Page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
};

test('P0 rebote: Mi perfil dice que el correo rebota e Intentar otra vez deja la confirmación nueva', async ({ page }) => {
  await stopped('BOUNCE');
  await loginUI(page, OWNER);
  await expect(page.getByTestId('email-confirmation-reminder-panel')).toHaveCount(0);
  await page.goto('/dashboard/profile');

  const section = page.getByRole('region', { name: 'Avisos' });
  const alert = section.getByTestId('email-stop-alert');
  await expect(alert).toContainText('Tu correo rebota');
  await expect(alert).toContainText(`Los correos a ${OWNER.email} no llegan, así que dejamos de enviarte avisos.`);

  const posted: string[] = [];
  await page.route('**/api/v1/me/email-confirmation', async (route) => {
    if (route.request().method() === 'POST') {
      posted.push(route.request().method());
      await route.fulfill({ json: reopened });
    } else await route.continue();
  });
  await alert.getByRole('button', { name: 'Intentar otra vez' }).click();
  await expect(page.getByText('Confirmación enviada.', { exact: true })).toBeVisible();
  const reminder = section.getByTestId('email-confirmation-reminder-profile');
  await expect(reminder).toContainText('Falta confirmar tu correo');
  await expect(reminder).toContainText(`Te enviamos una confirmación nueva a ${OWNER.email}. Al abrirla vuelven los avisos.`);
  await expect(reminder.getByRole('button')).toHaveCount(0);
  await expect(alert).toHaveCount(0);
  expect(posted).toEqual(['POST']);
});

test('P0 rebote: con una queja dice que marcó un aviso como spam y cabe en el celular', async ({ page }) => {
  await stopped('COMPLAINT');
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/profile');
  const alert = page.getByTestId('email-stop-alert');
  await expect(alert).toContainText('Marcaste un aviso como spam');
  await expect(alert.getByRole('button', { name: 'Intentar otra vez' })).toBeVisible();
  await fitsTheScreen(page);
});

test('P0 rebote: pasado el límite de intentos dice a qué hora volver a pedir y sigue la franja', async ({ page }) => {
  await stopped('BOUNCE');
  await loginUI(page, OWNER);
  await page.goto('/dashboard/profile');
  await page.route('**/api/v1/me/email-confirmation', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 429,
        headers: { 'retry-after': '2400', 'content-type': 'application/problem+json' },
        body: JSON.stringify({ type: 'about:blank', title: 'Demasiadas peticiones', status: 429, detail: 'Ya pediste varios enlaces.' }),
      });
    } else await route.continue();
  });
  const alert = page.getByTestId('email-stop-alert');
  await alert.getByRole('button', { name: 'Intentar otra vez' }).click();
  await expect(alert).toContainText(/Ya pediste varios enlaces\. Podrás pedir otro a las \d{1,2}:\d{2} [ap]\. m\./);
  await expect(alert).toContainText('Tu correo rebota');
});

test('P0 rebote: con el aviso apagado no aparece la franja', async ({ page }) => {
  await stopped('BOUNCE');
  const user = await ownerRow();
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id, deletedAt: null } });
  await db.membership.update({ where: { id: membership.id }, data: { dueNoticeEnabled: false } });
  await loginUI(page, OWNER);
  await page.goto('/dashboard/profile');
  await expect(page.getByRole('region', { name: 'Avisos' })).toBeVisible();
  await expect(page.getByTestId('email-stop-alert')).toHaveCount(0);
});
