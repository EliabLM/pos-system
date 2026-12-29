import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

const signed = (value: number) => (value < 0 ? `− ${money(-value)}` : value > 0 ? `+ ${money(value)}` : money(0));

interface Summary {
  writtenOff: number;
  recovered: number;
  lostBalances: number;
  netProfit: number;
}

test('P0 saldos perdidos en Pérdidas y ganancias: la línea resta lo dado por perdido hoy y lleva al filtro Perdidos', async ({ page }) => {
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
  const luis = (await call('POST', '/customers', { firstName: `Luis${tag}`, lastName: 'Herrera' }, true)) as { id: string };
  const product = (await call('POST', '/products', { name: `Taladro PyG ${tag}`, costPrice: 65_000, salePrice: 100_000, currentStock: 10 })) as {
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
  )) as { id: string };
  await call('POST', `/sales/${sale.id}/write-off`, { reason: 'Se fue de la ciudad y no contesta el teléfono.' }, true);

  const report = page.waitForResponse(
    (response) => response.url().includes('/api/v1/reports/financial/profit-loss') && response.request().method() === 'GET' && response.ok(),
  );
  await page.goto('/dashboard/reports/financial/profit-loss');
  const { summary } = (await (await report).json()) as { summary: Summary };
  expect(summary.writtenOff).toBeGreaterThanOrEqual(80_000);

  const card = page.getByTestId('profit-loss-lost-balances-card');
  await expect(card).toContainText('Saldos perdidos');
  await expect(card).toContainText(signed(summary.lostBalances));
  const line = page.getByTestId('profit-loss-lost-balances');
  await expect(line.getByTestId('profit-loss-lost-balances-amount')).toHaveText(signed(summary.lostBalances));
  await expect(line).toContainText('Dados por perdidos');
  await expect(line).toContainText(signed(-summary.writtenOff));
  await expect(page.getByTestId('profit-loss-net-profit')).toHaveText(money(summary.netProfit));

  await line.getByRole('link', { name: 'Ver saldos perdidos' }).click();
  await expect(page).toHaveURL(/\/dashboard\/accounts-receivable\?filtro=perdidos$/);
  await expect(page.getByRole('button', { name: 'Perdidos' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('written-off-row').filter({ hasText: `Luis${tag}` })).toBeVisible();
});
