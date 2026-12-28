import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

const overdueOfSales = async (page: Page) => {
  const response = await page.request.get('/api/v1/sales?status=OVERDUE&limit=1');
  expect(response.status()).toBe(200);
  return (await response.json()).overdue.total as number;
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
  const product = (await call('POST', '/products', {
    name: `Arroz por cobrar ${tag}`,
    costPrice: 1000,
    salePrice: 10_000,
    currentStock: 100,
  })) as { id: string };
  const sell = async (dueDate: string, quantity: number, paid: number) => {
    await call(
      'POST',
      '/sales',
      {
        sellerId: seller.id,
        customerId: marta.id,
        status: 'CREDIT',
        dueDate,
        saleDate: '2026-01-05T10:00:00-05:00',
        items: [{ productId: product.id, quantity }],
        payments: paid > 0 ? [{ paymentMethodId: cash.id, amount: paid }] : [],
      },
      true,
    );
  };
  await sell('2026-01-20', 10, 20_000);
  await sell(bogotaDay(3), 12, 0);
  await sell(bogotaDay(30), 5, 0);
  await call('PATCH', `/products/${product.id}`, { isActive: false });

  await page.getByRole('link', { name: 'Cuentas por cobrar' }).click();
  await expect(page).toHaveURL(/\/dashboard\/accounts-receivable$/);
  await expect(page.getByRole('heading', { name: 'Cuentas por cobrar' })).toBeVisible();
  await expect(page.getByTestId('receivable-overdue')).toHaveText(money(await overdueOfSales(page)));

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

  await page.getByRole('button', { name: 'Vencidos' }).click();
  await expect(row).toHaveCount(1);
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
  await expect(page.getByLabel('Tienda')).toHaveCount(0);
  await expect(page.getByTestId('receivable-overdue')).toHaveText(money(await overdueOfSales(page)));
});
