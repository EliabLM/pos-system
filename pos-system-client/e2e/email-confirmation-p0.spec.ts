import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@pos/core/prisma-client';
import { issueEmailConfirmation } from '@pos/core/email-confirmation';

const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());

async function newUser() {
  const email = `p0-correo-${randomUUID()}@pos.test`;
  const user = await db.user.create({ data: { email, name: 'Andrea Confirma' }, select: { id: true, email: true } });
  return user;
}

const link = (token: string) => `/confirmar-correo?token=${encodeURIComponent(token)}`;

async function fitsTheScreen(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('P0 confirmar el correo: el enlace confirma y el viejo o el alterado dicen cómo pedir otro', async ({ page }) => {
  const user = await newUser();
  const old = await issueEmailConfirmation({ userId: user.id, email: user.email, nonce: randomUUID() });
  const latest = await issueEmailConfirmation({ userId: user.id, email: user.email, nonce: randomUUID() });

  for (const token of [old, 'no-es-un-enlace']) {
    await page.goto(link(token));
    await expect(page.getByRole('heading', { name: 'Este enlace ya no sirve' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Los enlaces duran 7 días y solo sirve el último.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Entrar a POS' })).toHaveAttribute('href', '/dashboard');
  }
  expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(link(latest));
  await expect(page.getByRole('heading', { name: 'Tu correo quedó confirmado' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(`te llega a ${user.email} el aviso de vencimientos`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a POS' })).toHaveAttribute('href', '/dashboard');
  await fitsTheScreen(page);
  expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBe(true);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tu correo quedó confirmado' })).toBeVisible({ timeout: 15_000 });
});

test('P0 confirmar el correo: sin enlace la página no confirma nada', async ({ page }) => {
  await page.goto('/confirmar-correo');
  await expect(page.getByRole('heading', { name: 'Este enlace ya no sirve' })).toBeVisible({ timeout: 15_000 });
});
