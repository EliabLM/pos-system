import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const LABEL = 'Avisarme por correo de lo que debo y lo que me deben';
const TITLE = 'Confirma tu correo para recibir el aviso de vencimientos';

test.describe.configure({ mode: 'serial' });

const ownerRow = () => db.user.findFirstOrThrow({ where: { email: OWNER.email, isDeleted: false }, select: { id: true } });

const confirmed = async (value: boolean) => {
  const user = await ownerRow();
  await db.user.update({ where: { id: user.id }, data: { emailVerified: value } });
  await db.verification.deleteMany({ where: { identifier: `email-confirmation:${user.id}` } });
  if (!value) {
    await db.verification.create({
      data: { identifier: `email-confirmation:${user.id}`, value: randomUUID(), expiresAt: new Date(Date.now() + 86_400_000) },
    });
  }
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id, deletedAt: null } });
  await db.membership.update({ where: { id: membership.id }, data: { dueNoticeEnabled: true } });
};

test.afterAll(async () => {
  await confirmed(true);
  await db.$disconnect();
});

const status = { email: OWNER.email, verified: false, sent: true, available: true, needsConfirmation: true };

const fitsTheScreen = async (page: Page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
};

test('P0 recordatorio: el Panel dice que falta confirmar el correo, a cuál se envió, y Reenviar confirma que salió', async ({ page }) => {
  await confirmed(false);
  await loginUI(page, OWNER);

  const reminder = page.getByTestId('email-confirmation-reminder-panel');
  await expect(reminder).toContainText(TITLE);
  await expect(reminder).toContainText(`Te enviamos el enlace a ${OWNER.email}.`);

  await page.route('**/api/v1/me/email-confirmation', async (route) => {
    if (route.request().method() === 'POST') await route.fulfill({ json: status });
    else await route.continue();
  });
  await reminder.getByRole('button', { name: 'Reenviar' }).click();
  await expect(page.getByText('Enlace enviado.', { exact: true })).toBeVisible();
  await expect(reminder).toContainText(`Te enviamos un enlace nuevo a ${OWNER.email}. Dura 7 días.`);
  await expect(reminder.getByRole('button', { name: 'Reenviar' })).toHaveCount(0);
});

test('P0 recordatorio: pasado el límite de intentos dice a qué hora volver a pedir', async ({ page }) => {
  await confirmed(false);
  await loginUI(page, OWNER);
  await page.route('**/api/v1/me/email-confirmation', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 429,
        headers: { 'retry-after': '2400', 'content-type': 'application/problem+json' },
        body: JSON.stringify({ type: 'about:blank', title: 'Demasiadas peticiones', status: 429, detail: 'Ya pediste varios enlaces.' }),
      });
    } else await route.continue();
  });

  const reminder = page.getByTestId('email-confirmation-reminder-panel');
  await reminder.getByRole('button', { name: 'Reenviar' }).click();
  await expect(reminder).toContainText(/Ya pediste varios enlaces\. Podrás pedir otro a las \d{1,2}:\d{2} [ap]\. m\./);
  await expect(reminder.getByRole('button', { name: 'Reenviar' })).toHaveCount(0);
});

test('P0 recordatorio: si el correo no sale lo dice y deja volver a intentar', async ({ page }) => {
  await confirmed(false);
  await loginUI(page, OWNER);
  await page.route('**/api/v1/me/email-confirmation', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 503,
        headers: { 'content-type': 'application/problem+json' },
        body: JSON.stringify({ type: 'about:blank', title: 'No disponible', status: 503, detail: 'No pudimos enviar el correo. Intenta de nuevo en unos minutos' }),
      });
    } else await route.continue();
  });

  const reminder = page.getByTestId('email-confirmation-reminder-panel');
  await reminder.getByRole('button', { name: 'Reenviar' }).click();
  await expect(reminder).toContainText('No pudimos enviar el correo. Intenta de nuevo en unos minutos');
  await expect(reminder.getByRole('button', { name: 'Reenviar' })).toBeEnabled();
});

test('P0 recordatorio: junto al interruptor de Mi perfil sale mientras esté encendido y se quita al apagarlo', async ({ page }) => {
  await confirmed(false);
  await loginUI(page, OWNER);
  await page.goto('/dashboard/profile');

  const section = page.getByRole('region', { name: 'Avisos' });
  const reminder = section.getByTestId('email-confirmation-reminder-profile');
  await expect(reminder).toContainText('Falta confirmar tu correo');
  await expect(reminder).toContainText(`Te enviamos el enlace a ${OWNER.email}. Hasta que lo abras no te llega el aviso.`);

  await section.getByRole('switch', { name: LABEL }).click();
  await expect(page.getByText('Apagaste el aviso por correo. Puedes encenderlo cuando quieras.')).toBeVisible();
  await expect(reminder).toHaveCount(0);

  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Panel', level: 1 })).toBeVisible();
  await expect(page.getByTestId('email-confirmation-reminder-panel')).toHaveCount(0);

  await page.goto('/dashboard/profile');
  await page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL }).click();
  await expect(page.getByTestId('email-confirmation-reminder-profile')).toBeVisible();
});

test('P0 recordatorio: con el correo confirmado no aparece ni en el Panel ni en Mi perfil', async ({ page }) => {
  await confirmed(true);
  await loginUI(page, OWNER);
  await expect(page.getByRole('heading', { name: 'Panel', level: 1 })).toBeVisible();
  await expect(page.getByTestId('email-confirmation-reminder-panel')).toHaveCount(0);
  await page.goto('/dashboard/profile');
  await expect(page.getByRole('region', { name: 'Avisos' }).getByRole('switch', { name: LABEL })).toBeVisible();
  await expect(page.getByTestId('email-confirmation-reminder-profile')).toHaveCount(0);
});

test('P0 recordatorio: en el celular el Panel y Mi perfil caben en la pantalla', async ({ page }) => {
  await confirmed(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUI(page, OWNER);
  await expect(page.getByTestId('email-confirmation-reminder-panel')).toBeVisible();
  await fitsTheScreen(page);
  await page.goto('/dashboard/profile');
  await expect(page.getByTestId('email-confirmation-reminder-profile')).toBeVisible();
  await fitsTheScreen(page);
});

test('P0 recordatorio: el administrador no lo ve y no pide el estado del correo', async ({ page }) => {
  await confirmed(false);
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/me/email-confirmation')) asked.push(request.method());
  });
  await loginUI(page, ADMIN);
  await expect(page.getByRole('heading', { name: 'Panel', level: 1 })).toBeVisible();
  await expect(page.getByTestId('email-confirmation-reminder-panel')).toHaveCount(0);
  expect(asked).toEqual([]);
});
