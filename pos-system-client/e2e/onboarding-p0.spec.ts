import { test, expect } from '@playwright/test';
import { createPrismaClient } from '../src/lib/prisma-client';

// #11: registro libre → onboarding → crear negocio → el usuario es OWNER de él.
// Consultas de verificación, nunca mutaciones directas: el actor de las escrituras es Next.
const db = createPrismaClient();
test.afterAll(async () => db.$disconnect());

test('P0 registro y onboarding: crea solo el usuario y luego su negocio, donde queda como OWNER', async ({ page }) => {
  const email = `p0-onb-${crypto.randomUUID()}@pos.test`;
  const nit = String(Date.now()).slice(-10);

  await page.goto('/auth/register');
  await page.getByPlaceholder('Juan Pérez').fill('Dueña Onboarding');
  await page.getByPlaceholder('nombre@ejemplo.com').fill(email);
  await page.locator('input[name="password"]').fill('Registro123!');
  await page.locator('input[name="confirmPassword"]').fill('Registro123!');
  await page.getByRole('button', { name: /crear cuenta/i }).click();
  await expect(page.getByText('¡Cuenta creada!')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/onboarding/);

  // El registro no crea membresía: sin rol ni organización hasta el onboarding.
  const user = await db.user.findFirstOrThrow({ where: { email, isDeleted: false } });
  expect(await db.membership.count({ where: { userId: user.id } })).toBe(0);

  // Sin membresía no entra al dashboard.
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/onboarding/);

  await page.getByRole('combobox').filter({ hasText: 'Selecciona un tipo de negocio' }).click();
  await page.getByRole('option', { name: /Zapatería/ }).click();
  await page.getByPlaceholder('Ej: Tecnología Innovadora S.A.S').fill('Negocio Onboarding');
  await page.getByPlaceholder('Ej: +57 300 123 4567').fill('+57 300 123 4567');
  await page.getByPlaceholder('Ej: Calle 123 #45-67, Cartagena, Colombia').fill('Calle 10 #20-30, Cartagena');
  await page.getByPlaceholder('Ej: 900.123.456-7').fill(nit);
  await page.getByRole('button', { name: 'Crear mi empresa' }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });

  const memberships = await db.membership.findMany({ where: { userId: user.id, deletedAt: null } });
  expect(memberships).toHaveLength(1);
  expect(memberships[0].role).toBe('OWNER');
  expect(memberships[0].status).toBe('ACTIVE');
  const org = await db.organization.findUniqueOrThrow({ where: { id: memberships[0].organizationId } });
  expect(org.name).toBe('Negocio Onboarding');
  expect(org.nit).toBe(nit);
  expect(org.isActive).toBe(true);
});

// CC-POS-24: NIT único por negocio. El segundo negocio con el mismo NIT (escrito
// con otro formato) ve el mensaje junto al campo y no pierde lo que escribió.
test('NIT repetido: el formulario muestra el mensaje junto al campo y conserva lo escrito', async ({ browser }) => {
  const digits = String(Date.now()).slice(-9);
  const formatted = `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}-1`;
  const plain = `${digits}-1`;

  const register = async (email: string) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('/auth/register');
    await page.getByPlaceholder('Juan Pérez').fill('Dueña NIT');
    await page.getByPlaceholder('nombre@ejemplo.com').fill(email);
    await page.locator('input[name="password"]').fill('Registro123!');
    await page.locator('input[name="confirmPassword"]').fill('Registro123!');
    await page.getByRole('button', { name: /crear cuenta/i }).click();
    await expect(page.getByText('¡Cuenta creada!')).toBeVisible();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page).toHaveURL(/\/onboarding/);
    return { context, page };
  };
  const fillAndSubmit = async (page: import('@playwright/test').Page, name: string, nit: string) => {
    await page.getByRole('combobox').filter({ hasText: 'Selecciona un tipo de negocio' }).click();
    await page.getByRole('option', { name: /Zapatería/ }).click();
    await page.getByPlaceholder('Ej: Tecnología Innovadora S.A.S').fill(name);
    await page.getByPlaceholder('Ej: +57 300 123 4567').fill('+57 300 123 4567');
    await page.getByPlaceholder('Ej: Calle 123 #45-67, Cartagena, Colombia').fill('Calle 10 #20-30, Cartagena');
    await page.getByPlaceholder('Ej: 900.123.456-7').fill(nit);
    await page.getByRole('button', { name: 'Crear mi empresa' }).click();
  };

  const first = await register(`p0-nit-a-${crypto.randomUUID()}@pos.test`);
  await fillAndSubmit(first.page, 'Negocio NIT Uno', formatted);
  await expect(first.page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  await first.context.close();

  const second = await register(`p0-nit-b-${crypto.randomUUID()}@pos.test`);
  await fillAndSubmit(second.page, 'Negocio NIT Dos', plain);
  const nitField = second.page.getByPlaceholder('Ej: 900.123.456-7');
  await expect(second.page.getByText('Ya existe un negocio registrado con ese NIT')).toBeVisible();
  await expect(second.page).toHaveURL(/\/onboarding/);
  await expect(nitField).toHaveValue(plain);
  await expect(second.page.getByPlaceholder('Ej: Tecnología Innovadora S.A.S')).toHaveValue('Negocio NIT Dos');
  await expect(second.page.getByPlaceholder('Ej: +57 300 123 4567')).toHaveValue('+57 300 123 4567');
  await second.page.screenshot({ path: 'e2e/.results/nit-duplicado.png' });
  await second.context.close();

  expect(await db.organization.count({ where: { nit: plain, isDeleted: false } })).toBe(1);
});
