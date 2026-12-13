import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';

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

  const user = await db.user.findFirstOrThrow({ where: { email, isDeleted: false } });
  expect(await db.membership.count({ where: { userId: user.id } })).toBe(0);

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/onboarding/);

  await page.getByRole('combobox').filter({ hasText: 'Selecciona un tipo de negocio' }).click();
  await page.getByRole('option', { name: /Zapatería/ }).click();
  await page.getByPlaceholder('Ej: Tecnología Innovadora S.A.S').fill('Calzado Deportivo La Esquina del Centro');
  await expect(page.getByText(/subdominio|pos-system\.com/i)).toHaveCount(0);
  await page.getByPlaceholder('Ej: +57 300 123 4567').fill('+57 300 123 4567');
  await page.getByPlaceholder('Ej: Calle 123 #45-67').fill('Calle 10 #20-30, Cartagena');
  await page.getByPlaceholder('Ej: 900.123.456-7').fill(nit);
  await page.getByLabel('Ciudad').fill('Medellín');
  await page.getByLabel('Departamento').fill('Antioquia');
  await page.getByRole('button', { name: 'Crear mi empresa' }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });

  const memberships = await db.membership.findMany({ where: { userId: user.id, deletedAt: null } });
  expect(memberships).toHaveLength(1);
  expect(memberships[0].role).toBe('OWNER');
  expect(memberships[0].status).toBe('ACTIVE');
  const org = await db.organization.findUniqueOrThrow({ where: { id: memberships[0].organizationId } });
  expect(org.name).toBe('Calzado Deportivo La Esquina del Centro');
  expect(org.nit).toBe(nit);
  expect(org.isActive).toBe(true);
  expect(org).toMatchObject({ city: 'Medellín', department: 'Antioquia' });

  const storeNamed = (name: string) =>
    db.store.findFirstOrThrow({ where: { organizationId: org.id, name, isDeleted: false } });
  const createStore = async (name: string, place?: { city: string; department: string }) => {
    await page.getByRole('button', { name: 'Crear nueva tienda' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.locator('input[name="name"]').fill(name);
    await sheet.locator('input[name="address"]').fill('Carrera 5 #10-15');
    if (place) {
      await sheet.getByLabel('Ciudad').fill(place.city);
      await sheet.getByLabel('Departamento').fill(place.department);
    }
    await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(sheet).toBeHidden();
  };

  await page.goto('/dashboard/stores');
  await createStore('Tienda sin ciudad');
  expect(await storeNamed('Tienda sin ciudad')).toMatchObject({ city: null, department: null, saleNumberPrefix: 'tienda-sin-ciudad' });

  await createStore('Tienda de Cali', { city: 'Cali', department: 'Valle del Cauca' });
  expect(await storeNamed('Tienda de Cali')).toMatchObject({ city: 'Cali', department: 'Valle del Cauca' });

  await page.getByRole('row', { name: /Tienda de Cali/ }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('Ciudad')).toHaveValue('Cali');
  await expect(sheet.getByLabel('Departamento')).toHaveValue('Valle del Cauca');
  await sheet.getByLabel('Ciudad').fill('Palmira');
  await sheet.getByLabel('Departamento').fill('');
  await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(sheet).toBeHidden();
  expect(await storeNamed('Tienda de Cali')).toMatchObject({ city: 'Palmira', department: null });
});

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
    await page.getByPlaceholder('Ej: Calle 123 #45-67').fill('Calle 10 #20-30, Cartagena');
    await page.getByPlaceholder('Ej: 900.123.456-7').fill(nit);
    await page.getByRole('button', { name: 'Crear mi empresa' }).click();
  };

  const first = await register(`p0-nit-a-${crypto.randomUUID()}@pos.test`);
  await fillAndSubmit(first.page, 'Negocio NIT Uno', formatted);
  await expect(first.page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  expect(await db.organization.findFirstOrThrow({ where: { nit: plain, isDeleted: false } }))
    .toMatchObject({ city: null, department: null });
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
