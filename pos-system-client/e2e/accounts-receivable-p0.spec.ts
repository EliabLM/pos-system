import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

const customersIn = async (page: Page, storeId: string) => {
  const response = await page.request.get(`/api/v1/accounts-receivable?storeId=${storeId}`);
  expect(response.status()).toBe(200);
  return (await response.json()).summary.customers as number;
};

const overdueOfDebts = async (page: Page, storeId?: string) => {
  const store = storeId ? `&storeId=${storeId}` : '';
  const response = await page.request.get(`/api/v1/sales?status=OVERDUE&limit=1${store}`);
  expect(response.status()).toBe(200);
  const receivable = await page.request.get(`/api/v1/accounts-receivable${storeId ? `?storeId=${storeId}` : ''}`);
  expect(receivable.status()).toBe(200);
  const openingBalances = (await receivable.json()).summary.openingBalances as { overdue: number } | null;
  return ((await response.json()).overdue.total as number) + (openingBalances?.overdue ?? 0);
};

test('P0 cuentas por cobrar: el propietario ve quién debe, busca y filtra lo vencido; el administrador ve solo su tienda', async ({
  page,
}) => {
  await loginUI(page, OWNER);
  const call = async (method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown, idempotent = false) => {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      ...(data === undefined ? {} : { data }),
      headers: idempotent ? { 'Idempotency-Key': randomUUID() } : {},
    });
    expect(response.status(), `${method} ${path}`).toBeLessThan(300);
    return response.status() === 204 ? null : await response.json();
  };
  const tag = Date.now();
  const seller = (await call('GET', '/sellers/me')) as { id: string };
  const methods = (await call('GET', '/payment-methods?limit=100')) as { data: { id: string; type: string }[] };
  const cash = methods.data.find((method) => method.type === 'CASH');
  if (!cash) throw new Error('La semilla no tiene un medio de pago en efectivo');
  const marta = (await call(
    'POST',
    '/customers',
    { firstName: `Marta${tag}`, lastName: 'Cobro', document: `9${tag}`, documentType: 'CC' },
    true,
  )) as { id: string };
  const jorge = (await call(
    'POST',
    '/customers',
    { firstName: `Jorge${tag}`, lastName: 'AlDia', phone: '3152076648' },
    true,
  )) as { id: string };
  const product = (await call('POST', '/products', {
    name: `Arroz por cobrar ${tag}`,
    costPrice: 1000,
    salePrice: 10_000,
    currentStock: 100,
  })) as { id: string };
  const sell = async (dueDate: string, quantity: number, paid: number, customerId = marta.id) =>
    (await call(
      'POST',
      '/sales',
      {
        sellerId: seller.id,
        customerId,
        status: 'CREDIT',
        dueDate,
        saleDate: '2026-01-05T10:00:00-05:00',
        items: [{ productId: product.id, quantity }],
        payments: paid > 0 ? [{ paymentMethodId: cash.id, amount: paid }] : [],
      },
      true,
    )) as { store: { id: string; name: string } };
  const { store } = await sell('2026-01-20', 10, 20_000);
  await sell(bogotaDay(3), 12, 0);
  await sell(bogotaDay(30), 5, 0);
  await sell(bogotaDay(10), 35, 0, jorge.id);
  const stores = (await call('GET', '/stores?limit=100')) as { data: { id: string; name: string }[] };
  const otherStore = stores.data.find((candidate) => candidate.id !== store.id);
  if (!otherStore) throw new Error('La semilla necesita una segunda tienda');
  await call('PATCH', `/products/${product.id}`, { isActive: false });

  await page.getByRole('link', { name: 'Cuentas por cobrar', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/accounts-receivable$/);
  await expect(page.getByRole('heading', { name: 'Cuentas por cobrar' })).toBeVisible();
  await expect(page.getByTestId('receivable-overdue')).toHaveText(money(await overdueOfDebts(page)));

  await page.getByLabel('Buscar cliente').fill(`marta${tag}`);
  const row = page.getByTestId('receivable-customer');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`Marta${tag} Cobro`);
  await expect(row).toContainText(`CC 9${tag} · Sin teléfono`);
  await expect(row).toContainText(money(250_000));
  await expect(row).toContainText(money(80_000));
  await expect(row).toContainText('20 ene');

  await page.getByLabel('Buscar cliente').fill(`9${tag}`);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`Marta${tag} Cobro`);

  await page.getByLabel('Buscar cliente').fill(`${tag}`);
  await expect(row).toHaveCount(2);
  await expect(row.nth(0)).toContainText(`Marta${tag} Cobro`);
  await expect(row.nth(1)).toContainText(`Jorge${tag} AlDia`);
  await expect(row.nth(1)).toContainText(money(350_000));
  await page.getByRole('button', { name: 'Vencidos' }).click();
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`Marta${tag} Cobro`);
  await page.getByRole('button', { name: 'Todos' }).click();
  await expect(row).toHaveCount(2);

  await page.getByRole('combobox', { name: 'Tienda', exact: true }).click();
  await page.getByRole('option', { name: store.name, exact: true }).click();
  const inStore = await customersIn(page, store.id);
  await expect(page.getByTestId('receivable-count')).toHaveText(
    `${inStore === 2 ? '2' : `2 de ${inStore}`} clientes en ${store.name}`,
  );
  await expect(page.getByTestId('receivable-overdue')).toHaveText(money(await overdueOfDebts(page, store.id)));
  await expect(row).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Tienda', exact: true }).click();
  await page.getByRole('option', { name: otherStore.name, exact: true }).click();
  await expect(page.getByTestId('receivable-overdue')).toHaveText(money(await overdueOfDebts(page, otherStore.id)));
  await expect(page.getByTestId('receivable-no-rows')).toHaveText(`Ningún cliente coincide con «${tag}».`);
  await page.getByRole('combobox', { name: 'Tienda', exact: true }).click();
  await page.getByRole('option', { name: 'Todas las tiendas' }).click();
  await expect(row).toHaveCount(2);

  await page.getByLabel('Buscar cliente').fill('nadie-coincide-con-esto');
  await expect(page.getByTestId('receivable-no-rows')).toHaveText('Ningún cliente coincide con «nadie-coincide-con-esto».');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Buscar cliente').fill(`marta${tag}`);
  await expect(row).toHaveCount(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);

  await page.context().clearCookies();
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginUI(page, ADMIN);
  await page.goto('/dashboard/accounts-receivable');
  await expect(page.getByTestId('receivable-store-notice')).toContainText('Ves solo lo que deben en');
  await expect(page.getByRole('combobox', { name: 'Tienda', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('receivable-overdue')).toHaveText(money(await overdueOfDebts(page)));
});

test('P0 cuentas por cobrar: la tarjeta del Panel trae las cifras de la pantalla y la abre; el administrador ve su tienda', async ({
  page,
}) => {
  const summaryOf = async () => {
    const response = await page.request.get('/api/v1/accounts-receivable');
    expect(response.status()).toBe(200);
    return (await response.json()).summary as { total: number; overdue: number };
  };

  await loginUI(page, OWNER);
  const card = page.getByTestId('dashboard-accounts-receivable');
  await expect(card).toBeVisible();
  const owner = await summaryOf();
  await expect(card.getByTestId('dashboard-receivable-total')).toHaveText(money(owner.total));
  await expect(card.getByTestId('dashboard-receivable-overdue')).toHaveText(money(owner.overdue));

  await card.getByRole('link', { name: 'Ver cuentas por cobrar' }).click();
  await expect(page).toHaveURL(/\/dashboard\/accounts-receivable$/);

  await page.context().clearCookies();
  await loginUI(page, ADMIN);
  const admin = await summaryOf();
  await expect(page.getByTestId('dashboard-receivable-total')).toHaveText(money(admin.total));
  await expect(page.getByTestId('dashboard-receivable-overdue')).toHaveText(money(admin.overdue));
});

test('P0 cuentas por cobrar: el propietario y el administrador descargan el Excel de lo que ven', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/accounts-receivable');
  await expect(page.getByRole('heading', { name: 'Cuentas por cobrar' })).toBeVisible();
  await expect(page.getByTestId('receivable-customer').first()).toBeVisible();

  const ownerDownload = page.waitForEvent('download');
  await page.getByTestId('receivable-excel').click();
  const ownerFile = await ownerDownload;
  expect(ownerFile.suggestedFilename()).toMatch(/^cuentas-por-cobrar-\d{2}-[a-z]{3}-\d{4}\.xlsx$/);
  await expect(page.getByText('una fila por venta o saldo inicial con saldo, y el total')).toBeVisible();
  await expect(page.getByTestId('receivable-excel')).toBeEnabled();

  await page.context().clearCookies();
  await loginUI(page, ADMIN);
  await page.goto('/dashboard/accounts-receivable');
  await expect(page.getByTestId('receivable-store-notice')).toBeVisible();
  const adminDownload = page.waitForEvent('download');
  await page.getByTestId('receivable-excel').click();
  expect((await adminDownload).suggestedFilename()).toMatch(/^cuentas-por-cobrar-\d{2}-[a-z]{3}-\d{4}\.xlsx$/);
});

test('P0 cuentas por cobrar: con Vencidos el Excel aclara que trae todo, sigue la tienda elegida y avisa si falla', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/accounts-receivable');
  await expect(page.getByTestId('receivable-customer').first()).toBeVisible();
  const note = page.getByTestId('receivable-excel-note');
  await expect(note).toHaveCount(0);

  await page.getByRole('button', { name: 'Vencidos' }).click();
  await expect(note).toHaveText('El Excel trae todas las deudas de todas las tiendas, no solo las vencidas.');
  await page.getByRole('button', { name: 'Todos' }).click();
  await expect(note).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Tienda', exact: true }).click();
  const option = page.getByRole('option').nth(1);
  const storeName = (await option.textContent())?.trim() ?? '';
  await option.click();
  await page.getByRole('button', { name: 'Vencidos' }).click();
  await expect(note).toContainText(storeName.replace(/ \(.*\)$/, ''));

  const asked = page.waitForRequest((request) => request.url().includes('/accounts-receivable/export'));
  const download = page.waitForEvent('download');
  await page.getByTestId('receivable-excel').click();
  expect(new URL((await asked).url()).searchParams.get('storeId')).not.toBeNull();
  await download;

  await page.route('**/accounts-receivable/export*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      body: JSON.stringify({ type: 'about:blank', title: 'Error interno', status: 500, detail: 'Error interno' }),
    }),
  );
  await page.getByTestId('receivable-excel').click();
  await expect(page.getByTestId('receivable-excel')).toBeEnabled();
  await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible();
});
