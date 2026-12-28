import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

test('P0 cuenta de un cliente: se abre desde la lista y desde la ficha, con el mismo saldo; el administrador ve solo su tienda', async ({
  page,
}) => {
  await loginUI(page, OWNER);
  const call = async (method: 'GET' | 'POST', path: string, data?: unknown, idempotent = false) => {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      ...(data === undefined ? {} : { data }),
      headers: idempotent ? { 'Idempotency-Key': randomUUID() } : {},
    });
    expect(response.status(), `${method} ${path}`).toBeLessThan(300);
    return await response.json();
  };
  const tag = Date.now();
  const seller = (await call('GET', '/sellers/me')) as { id: string };
  const methods = (await call('GET', '/payment-methods?limit=100')) as { data: { id: string; type: string }[] };
  const cash = methods.data.find((method) => method.type === 'CASH');
  if (!cash) throw new Error('La semilla no tiene un medio de pago en efectivo');
  const marta = (await call('POST', '/customers', { firstName: `Marta${tag}`, lastName: 'Cuenta', document: `8${tag}`, documentType: 'CC' }, true)) as {
    id: string;
  };
  const product = (await call('POST', '/products', { name: `Arroz cuenta ${tag}`, costPrice: 1000, salePrice: 10_000, currentStock: 100 })) as {
    id: string;
  };
  const sell = async (dueDate: string, quantity: number, paid: number) =>
    (await call(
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
    )) as { saleNumber: string };
  const first = await sell('2026-01-20', 18, 100_000);
  await sell(bogotaDay(3), 12, 0);

  await page.goto('/dashboard/accounts-receivable');
  await page.getByLabel('Buscar cliente').fill(`marta${tag}`);
  const row = page.getByTestId('receivable-customer');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(money(200_000));
  await row.click();

  await expect(page).toHaveURL(new RegExp(`/dashboard/accounts-receivable/${marta.id}$`), { timeout: 30_000 });
  await expect(page.getByTestId('account-title')).toHaveText(`Marta${tag} Cuenta`);
  await expect(page.getByTestId('account-balance')).toHaveText(money(200_000));
  const debts = page.getByTestId('account-debt');
  await expect(debts).toHaveCount(2);
  await expect(debts.nth(0)).toContainText(first.saleNumber);
  await expect(debts.nth(0)).toContainText(money(80_000));
  await expect(debts.nth(0)).toContainText('Vencida');
  await expect(debts.nth(1)).toContainText(money(120_000));
  await expect(debts.nth(1)).toContainText('Vence pronto');
  const payments = page.getByTestId('account-payment');
  await expect(payments).toHaveCount(1);
  await expect(payments.first()).toContainText(money(100_000));
  await expect(payments.first()).toContainText(first.saleNumber);

  await debts.nth(0).getByRole('button', { name: `Abrir la venta ${first.saleNumber}` }).click();
  await expect(page.getByRole('dialog')).toContainText(first.saleNumber);
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto('/dashboard/customers');
  await page.getByPlaceholder(/buscar/i).first().fill(`Marta${tag}`);
  const customerRow = page.getByRole('row').filter({ hasText: `Marta${tag}` });
  await expect(customerRow).toHaveCount(1);
  await expect(async () => {
    await page.keyboard.press('Escape');
    await customerRow.getByRole('button').last().click();
    await page.getByRole('menuitem', { name: 'Ver detalles' }).click({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId('customer-receivable')).toContainText(money(200_000));
  await page.getByRole('link', { name: 'Ver cuenta' }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/accounts-receivable/${marta.id}$`), { timeout: 30_000 });

  type Account = { store: { id: string } | null; summary: { balance: number }; debts: { saleNumber: string; balance: number; store: { id: string } }[] };
  const ownerView = (await call('GET', `/accounts-receivable/customers/${marta.id}`)) as Account;
  expect(ownerView.debts).toHaveLength(2);

  await page.context().clearCookies();
  await loginUI(page, ADMIN);
  const adminView = (await (await page.request.get(`/api/v1/accounts-receivable/customers/${marta.id}`)).json()) as Account;
  const adminStoreId = adminView.store?.id;
  expect(adminStoreId).toBeTruthy();
  const expected = ownerView.debts.filter((debt) => debt.store.id === adminStoreId);

  await page.goto(`/dashboard/accounts-receivable/${marta.id}`);
  await expect(page.getByTestId('account-store-notice')).toContainText(`Ves solo lo que Marta${tag} debe en`);
  const adminDebts = page.getByTestId('account-debt');
  await expect(adminDebts).toHaveCount(expected.length);
  for (const [index, debt] of expected.entries()) {
    await expect(adminDebts.nth(index)).toContainText(debt.saleNumber);
    await expect(adminDebts.nth(index)).toContainText(money(debt.balance));
  }
  await expect(page.getByTestId('account-balance')).toHaveText(money(expected.reduce((sum, debt) => sum + debt.balance, 0)));
  expect(adminView.summary.balance).toBe(expected.reduce((sum, debt) => sum + debt.balance, 0));
});
