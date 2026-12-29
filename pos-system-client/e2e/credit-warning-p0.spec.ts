import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

async function pickCustomer(page: Page, name: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Buscar cliente' }).fill(name);
  await page.getByRole('listbox', { name: 'Lista de clientes' }).getByRole('option', { name: new RegExp(name) }).first().click();
}

async function creditSale(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Seleccionar estado de la venta' }).click();
  await page.getByRole('option', { name: 'Pendiente' }).click();
  const due = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.getByLabel('Seleccionar fecha de vencimiento').fill(due);
}

async function fillSale(page: Page, productName: string, chooseStore = true): Promise<void> {
  await page.goto('/dashboard/sales/new');
  await expect(page.getByRole('heading', { name: 'Crear Nueva Factura' })).toBeVisible();
  if (chooseStore) {
    await page.getByRole('combobox', { name: 'Seleccionar tienda' }).click();
    await page.getByRole('option', { name: 'Store Central' }).click();
  }
  await page.getByRole('combobox', { name: 'Seleccionar vendedor' }).click();
  await page.getByRole('option', { name: 'Vendedor Demo' }).click();
  await page.getByRole('textbox', { name: 'Buscar productos' }).fill(productName);
  await page.getByRole('listitem', { name: `Agregar ${productName} a la venta` }).click();
  await expect(page.getByRole('spinbutton', { name: `Cantidad de ${productName}` })).toBeVisible();
}

test('P0 aviso al fiar: dice lo vencido y lo perdido, no bloquea y el administrador ve solo su tienda', async ({ page }) => {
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
  const newCustomer = async (firstName: string, digit: number) =>
    (await call('POST', '/customers', { firstName, lastName: 'Aviso', document: `7${tag}${digit}`, documentType: 'CC' }, true)) as { id: string };
  const luis = await newCustomer(`Luis${tag}`, 1);
  const alDia = await newCustomer(`Alda${tag}`, 2);
  const found = (await call('GET', '/products?search=Producto%20E')) as { data: { id: string; name: string }[] };
  const product = found.data.find((item) => item.name === 'Producto E');
  if (!product) throw new Error('La semilla no tiene Producto E');
  const sell = async (customerId: string, quantity: number, paid: number, dueDate: string) =>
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
    )) as { id: string };
  await sell(luis.id, 10, 0, '2026-01-20');
  const lost = await sell(luis.id, 10, 40_000, '2026-01-20');
  await call('POST', `/sales/${lost.id}/write-off`, { reason: 'Se fue de la ciudad' }, true);
  await sell(alDia.id, 1, 0, '2099-01-20');

  await fillSale(page, `Producto E`);
  await pickCustomer(page, `Luis${tag}`);
  await expect(page.getByTestId('credit-warning')).toHaveCount(0);

  await creditSale(page);
  const notice = page.getByTestId('credit-warning');
  await expect(notice).toContainText(`Debe ${money(120_000)} vencidos y tiene ${money(80_000)} perdidos.`);
  await expect(notice).toContainText('Puedes seguir con la venta.');
  await expect(notice.getByRole('link', { name: 'Ver cuenta' })).toHaveAttribute('href', `/dashboard/accounts-receivable/${luis.id}`);
  await expect(page.getByRole('button', { name: 'Crear Factura' })).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.getByRole('button', { name: 'Limpiar selección de cliente' }).click();
  await expect(notice).toHaveCount(0);
  await pickCustomer(page, `Alda${tag}`);
  await expect(page.getByTestId('credit-warning-checking')).toHaveCount(0);
  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId('credit-warning-error')).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Seleccionar estado de la venta' }).click();
  await page.getByRole('option', { name: 'Pagado' }).click();
  await page.getByRole('button', { name: 'Limpiar selección de cliente' }).click();
  await pickCustomer(page, `Luis${tag}`);
  await expect(notice).toHaveCount(0);

  await page.route('**/api/v1/customers/*/credit-warning', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
  await creditSale(page);
  await expect(page.getByTestId('credit-warning-error')).toContainText('No se pudo revisar si debe algo. Puedes vender igual.');
  await expect(page.getByRole('button', { name: 'Crear Factura' })).toBeEnabled();
  await page.unroute('**/api/v1/customers/*/credit-warning');
  await page.getByRole('button', { name: 'Limpiar selección de cliente' }).click();
  await pickCustomer(page, `Luis${tag}`);
  await expect(notice).toContainText(`Debe ${money(120_000)} vencidos`);
  await page.getByRole('button', { name: 'Crear Factura' }).click();
  await expect(page).toHaveURL(/\/dashboard\/sales(?:\?|$)/, { timeout: 30_000 });

  await page.context().clearCookies();
  await loginUI(page, ADMIN);
  const adminView = (await (await page.request.get(`/api/v1/customers/${luis.id}/credit-warning`)).json()) as {
    overdue: number;
    lost: number;
    store: { name: string } | null;
  };
  expect(adminView.store).not.toBeNull();
  expect(adminView.overdue + adminView.lost).toBeGreaterThan(0);
  expect(adminView.overdue).toBeLessThanOrEqual(120_000);
  expect(adminView.lost).toBeLessThanOrEqual(80_000);
  await fillSale(page, `Producto E`, false);
  await pickCustomer(page, `Luis${tag}`);
  await creditSale(page);
  const adminNotice = page.getByTestId('credit-warning');
  await expect(adminNotice).toContainText(`en ${adminView.store?.name}`);
  if (adminView.overdue > 0) await expect(adminNotice).toContainText(`${money(adminView.overdue)} vencidos`);
  if (adminView.lost > 0) await expect(adminNotice).toContainText(`${money(adminView.lost)} perdidos`);
});
