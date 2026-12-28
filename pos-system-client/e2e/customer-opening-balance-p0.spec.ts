import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

const call = async (page: Page, method: 'GET' | 'POST' | 'DELETE', path: string, data?: unknown, idempotent = false) => {
  const response = await page.request.fetch(`/api/v1${path}`, {
    method,
    ...(data === undefined ? {} : { data }),
    headers: idempotent ? { 'Idempotency-Key': randomUUID() } : {},
  });
  return { status: response.status(), body: (await response.json()) as Record<string, unknown> };
};

const pickStore = async (page: Page, name: string) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Tienda' }).click();
  await page.getByRole('option', { name, exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: 'Tienda' })).toContainText(name);
};

test('P0 saldo inicial de un cliente: se anota (también con cliente nuevo), suma en Cuentas por cobrar, se edita y se borra; el administrador solo lo ve', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const tag = Date.now();

  await loginUI(page, ADMIN);
  const me = (await call(page, 'GET', '/me')).body as { store: { id: string; name: string } };
  const adminStore = me.store;
  expect(adminStore?.id).toBeTruthy();
  await page.context().clearCookies();

  await loginUI(page, OWNER);
  const carmen = (await call(page, 'POST', '/customers', { firstName: `Carmen${tag}`, lastName: 'Ruiz', document: `7${tag}`, documentType: 'CC' }, true))
    .body as { id: string };

  await page.goto('/dashboard/accounts-receivable');
  await page.getByRole('button', { name: 'Anotar saldo inicial' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Anotar saldo inicial' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toContainText('Escoge la tienda donde le fió.');
  await expect(dialog).toContainText('Escribe un monto mayor que 0.');
  await expect(dialog).toContainText('Escribe cuándo vence.');

  await dialog.getByRole('combobox', { name: 'Cliente' }).fill(`Carmen${tag}`);
  await dialog.getByRole('option', { name: new RegExp(`Carmen${tag} Ruiz`) }).click();
  await pickStore(page, adminStore.name);
  await dialog.getByLabel('Monto').fill('150000');
  const pastDue = bogotaDay(-20);
  await dialog.getByLabel('Vence').fill(pastDue);
  await expect(dialog.getByTestId('opening-balance-due-hint')).toContainText('Ya pasó: saldrá vencido desde el');
  await dialog.getByLabel('Nota (opcional)').fill('Fiado de la libreta');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(new RegExp(`Saldo inicial anotado: Carmen${tag} Ruiz debe`))).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toBeHidden();

  await page.getByLabel('Buscar cliente').fill(`carmen${tag}`);
  const row = page.getByTestId('receivable-customer');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(money(150_000));
  await expect(row).toContainText('1 saldo inicial');

  await page.getByRole('button', { name: 'Anotar saldo inicial' }).click();
  await dialog.getByRole('combobox', { name: 'Cliente' }).fill(`Pedro${tag} Vargas`);
  await dialog.getByRole('button', { name: `Crear cliente «Pedro${tag} Vargas»` }).click();
  await expect(dialog.getByText('Cliente nuevo')).toBeVisible();
  await dialog.getByLabel('Documento (opcional)').fill(`CC 9${tag}`);
  await dialog.getByLabel('Celular (opcional)').fill('312 774 0951');
  await pickStore(page, adminStore.name);
  await dialog.getByLabel('Monto').fill('90000');
  await dialog.getByLabel('Vence').fill(bogotaDay(30));
  await dialog.getByRole('button', { name: 'Crear cliente y guardar' }).click();
  await expect(page.getByText(new RegExp(`Saldo inicial anotado: Pedro${tag} Vargas debe`))).toBeVisible({ timeout: 30_000 });

  await page.getByLabel('Buscar cliente').fill(`pedro${tag}`);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(money(90_000));

  await page.setViewportSize({ width: 390, height: 844 });
  const listOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(listOverflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto(`/dashboard/accounts-receivable/${carmen.id}`);
  await expect(page.getByTestId('account-balance')).toHaveText(money(150_000));
  const debt = page.getByTestId('account-debt');
  await expect(debt).toHaveCount(1);
  await expect(debt).toContainText('Saldo inicial');
  await expect(debt).toContainText('Vencida');
  await page.getByTestId('account-opening-balance').click();

  await expect(page.getByTestId('opening-balance-title')).toHaveText(`Saldo inicial de Carmen${tag} Ruiz`, { timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-balance')).toHaveText(money(150_000));
  await expect(page.getByText('Fiado de la libreta')).toBeVisible();
  await expect(page.getByTestId('opening-balance-no-payments')).toBeVisible();
  const detailUrl = page.url();

  await page.setViewportSize({ width: 390, height: 844 });
  const detailOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(detailOverflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.getByRole('button', { name: 'Editar' }).click();
  await expect(dialog.getByRole('heading', { name: 'Editar saldo inicial' })).toBeVisible();
  await dialog.getByLabel('Monto').fill('120000');
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-balance')).toHaveText(money(120_000));

  const pedro = (await call(page, 'GET', `/customers?search=Pedro${tag}&limit=5`)).body as { data: { id: string }[] };
  const pedroId = pedro.data[0]?.id ?? '';
  const blocked = await call(page, 'DELETE', `/customers/${pedroId}`);
  expect(blocked.status).toBe(422);
  expect(String(blocked.body.detail)).toContain('saldos iniciales');

  await page.context().clearCookies();
  await loginUI(page, ADMIN);
  await page.goto(detailUrl);
  await expect(page.getByTestId('opening-balance-title')).toHaveText(`Saldo inicial de Carmen${tag} Ruiz`, { timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-owner-only')).toContainText('Solo el propietario anota, edita o borra saldos iniciales.');
  await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0);
  await page.goto('/dashboard/accounts-receivable');
  await expect(page.getByRole('heading', { name: 'Cuentas por cobrar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Anotar saldo inicial' })).toHaveCount(0);

  await page.context().clearCookies();
  await loginUI(page, OWNER);
  await page.goto(detailUrl);
  await page.getByRole('button', { name: 'Borrar' }).click();
  await expect(dialog).toContainText(`Carmen${tag} Ruiz ya no debe estos ${money(120_000)}`);
  await dialog.getByRole('button', { name: 'Borrar' }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/accounts-receivable/${carmen.id}$`), { timeout: 30_000 });
  await expect(page.getByTestId('account-no-debts')).toBeVisible();
});
