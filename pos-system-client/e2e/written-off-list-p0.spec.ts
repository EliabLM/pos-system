import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

test('P0 saldos perdidos: el filtro Perdidos trae la venta de Luis con sus cifras, Ventas la marca y Deshacer la devuelve', async ({ page }) => {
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
  const luis = (await call('POST', '/customers', { firstName: `Luis${tag}`, lastName: 'Perdido' }, true)) as { id: string };
  const product = (await call('POST', '/products', { name: `Taladro lista ${tag}`, costPrice: 65_000, salePrice: 100_000, currentStock: 10 })) as {
    id: string;
  };
  const sale = (await call(
    'POST',
    '/sales',
    {
      sellerId: seller.id,
      customerId: luis.id,
      status: 'CREDIT',
      dueDate: '2026-11-10',
      saleDate: '2026-10-10T10:00:00-05:00',
      items: [{ productId: product.id, quantity: 2 }],
      payments: [{ paymentMethodId: cash.id, amount: 120_000 }],
    },
    true,
  )) as { id: string; saleNumber: string };
  await call('POST', `/sales/${sale.id}/write-off`, { reason: 'Se fue de la ciudad y no contesta el teléfono.' }, true);

  await page.goto('/dashboard/accounts-receivable');
  await page.getByRole('button', { name: 'Perdidos' }).click();
  const row = page.getByTestId('written-off-row').filter({ hasText: `Luis${tag}` });
  await expect(row).toContainText(sale.saleNumber);
  await expect(row).toContainText('Se fue de la ciudad y no contesta el teléfono.');
  await expect(row).toContainText(money(80_000));
  await expect(page.getByTestId('written-off-lost')).toBeVisible();
  await expect(page.getByTestId('written-off-recovered')).toBeVisible();

  await page.goto('/dashboard/sales');
  const saleRow = page.getByRole('row').filter({ hasText: sale.saleNumber });
  await expect(saleRow.getByTestId('sale-written-off-badge')).toHaveText('Saldo perdido');
  await expect(saleRow.getByTestId('sale-written-off-text')).toContainText(`${money(80_000)} perdidos desde el`);
  await expect(saleRow).not.toContainText('Vencida');

  await page.goto(`/dashboard/accounts-receivable/${luis.id}`);
  await expect(page.getByTestId('account-written-off')).toContainText('Saldos perdidos');
  await page.getByTestId('account-written-off').getByRole('button', { name: 'Deshacer' }).click();
  await page.getByTestId('undo-write-off-dialog').getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByTestId('account-written-off')).toHaveCount(0);
  await expect(page.getByTestId('account-balance')).toHaveText(money(80_000));
});
