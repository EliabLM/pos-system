import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

test('P0 abono de un saldo inicial: entra en el reparto por vencimiento, se corrige, se recibe desde su detalle y suma en Entradas y salidas', async ({
  page,
}) => {
  test.setTimeout(180_000);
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
  const today = bogotaDay(0);
  const seller = (await call('GET', '/sellers/me')) as { id: string };
  const methods = (await call('GET', '/payment-methods?limit=100')) as { data: { id: string; type: string; name: string }[] };
  const cash = methods.data.find((method) => method.type === 'CASH');
  if (!cash) throw new Error('La semilla no tiene un medio de pago en efectivo');
  const current = (await call('GET', '/shifts/current')) as { shift: { id: string; store: { id: string } } | null };
  const storeId = current.shift?.store.id;
  if (!storeId) throw new Error('El propietario de la semilla no tiene un turno abierto');
  const carmen = (await call('POST', '/customers', { firstName: `Carmen${tag}`, lastName: 'Ruiz', document: `8${tag}`, documentType: 'CC' }, true)) as {
    id: string;
  };
  const opening = (await call(
    'POST',
    '/accounts-receivable/opening-balances',
    { customerId: carmen.id, storeId, amount: 150_000, dueDate: bogotaDay(-5), notes: 'Fiado de la libreta' },
    true,
  )) as { id: string };
  const product = (await call('POST', '/products', { name: `Panela saldo ${tag}`, costPrice: 1000, salePrice: 10_000, currentStock: 100 })) as {
    id: string;
  };
  const sale = (await call(
    'POST',
    '/sales',
    { sellerId: seller.id, customerId: carmen.id, status: 'CREDIT', dueDate: bogotaDay(10), items: [{ productId: product.id, quantity: 5 }], payments: [] },
    true,
  )) as { id: string; saleNumber: string };
  type Flow = { summary: { cashInflows: number } };
  const inflows = async () => ((await call('GET', `/reports/financial/cash-flow?from=${today}&to=${today}`)) as Flow).summary.cashInflows;
  const before = await inflows();

  await page.goto(`/dashboard/accounts-receivable/${carmen.id}`);
  await expect(page.getByTestId('account-balance')).toHaveText(money(200_000), { timeout: 30_000 });
  await page.getByRole('button', { name: 'Recibir abono' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Medio de pago').click();
  await page.getByRole('option', { name: cash.name, exact: true }).click();
  await dialog.getByLabel(/Monto que entregó/).fill('100000');
  const lines = dialog.getByTestId('abono-line');
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText('Saldo inicial · vence');
  await expect(lines.nth(0)).toContainText('vencido');
  await expect(lines.nth(0)).toContainText(money(100_000));
  await expect(lines.nth(1)).toContainText(sale.saleNumber);
  await dialog.getByRole('button', { name: `Recibir ${money(100_000)}` }).click();
  await expect(page.getByText(`Abono recibido. Carmen${tag} queda debiendo ${money(100_000)}.`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('account-balance')).toHaveText(money(100_000));

  const payment = page.getByTestId('account-payment');
  await expect(payment).toHaveCount(1);
  await expect(payment).toContainText('Saldo inicial');
  await payment.click();
  await expect(page).toHaveURL(new RegExp(`/saldos-iniciales/${opening.id}$`), { timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-balance')).toHaveText(money(50_000), { timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-locked')).toContainText('Ya tiene abonos: no se puede editar ni borrar.');
  await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Borrar', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: `Editar abono de ${cash.name}` }).click();
  await dialog.getByLabel('Monto').fill('90000');
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-balance')).toHaveText(money(60_000));

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.getByRole('button', { name: 'Recibir abono' }).click();
  await expect(dialog).toContainText('Saldo disponible para abonar: $60.000');
  await dialog.getByLabel('Método de pago').click();
  await page.getByRole('option', { name: cash.name, exact: true }).click();
  await dialog.getByRole('button', { name: 'Registrar abono' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-balance')).toHaveText(money(0));
  await expect(page.getByTestId('opening-balance-payment')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Recibir abono' })).toHaveCount(0);

  expect((await inflows()) - before).toBe(150_000);

  await page.getByRole('button', { name: `Eliminar abono de ${cash.name}` }).first().click();
  await page.getByRole('button', { name: 'Confirmar eliminación del abono' }).click();
  await expect(page.getByText('Abono eliminado')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('opening-balance-payment')).toHaveCount(1);
  const left = (await inflows()) - before;
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThan(150_000);
  await expect(page.getByTestId('opening-balance-balance')).toHaveText(money(150_000 - left));
  await expect(page.getByRole('button', { name: 'Recibir abono' })).toBeVisible();
});
