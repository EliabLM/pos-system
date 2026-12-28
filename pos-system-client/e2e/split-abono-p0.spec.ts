import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

test('P0 abono repartido: $150.000 quedan en $80.000 y $70.000, en el turno abierto, y la cuenta baja a $50.000', async ({ page }) => {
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
  const methods = (await call('GET', '/payment-methods?limit=100')) as { data: { id: string; type: string; name: string }[] };
  const cash = methods.data.find((method) => method.type === 'CASH');
  if (!cash) throw new Error('La semilla no tiene un medio de pago en efectivo');
  const marta = (await call('POST', '/customers', { firstName: `Marta${tag}`, lastName: 'Abono', document: `9${tag}`, documentType: 'CC' }, true)) as {
    id: string;
  };
  const product = (await call('POST', '/products', { name: `Arroz abono ${tag}`, costPrice: 1000, salePrice: 10_000, currentStock: 100 })) as {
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
    )) as { id: string; saleNumber: string };
  const first = await sell('2026-01-20', 18, 100_000);
  const second = await sell(bogotaDay(3), 12, 0);

  const current = (await call('GET', '/shifts/current')) as { shift: { id: string } | null };
  const shiftId = current.shift?.id;
  if (!shiftId) throw new Error('El propietario de la semilla no tiene un turno abierto');
  type Sale = { payments: { amount: number; shiftId: string; paymentMethod: { id: string } }[] };
  const paidInShift = async (saleId: string) =>
    ((await call('GET', `/sales/${saleId}`)) as Sale).payments
      .filter((payment) => payment.shiftId === shiftId && payment.paymentMethod.id === cash.id)
      .map((payment) => payment.amount);
  const before = [await paidInShift(first.id), await paidInShift(second.id)];

  await page.goto(`/dashboard/accounts-receivable/${marta.id}`);
  await expect(page.getByTestId('account-balance')).toHaveText(money(200_000), { timeout: 30_000 });
  await page.getByRole('button', { name: 'Recibir abono' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`Recibir abono de Marta${tag} Abono`);
  await expect(dialog.getByTestId('abono-shift')).toContainText('Tu turno:');
  await dialog.getByLabel('Medio de pago').click();
  await page.getByRole('option', { name: (methods.data.find((method) => method.id === cash.id) ?? cash).name, exact: true }).click();
  await dialog.getByLabel(/Monto que entregó/).fill('300000');
  await expect(dialog.getByTestId('abono-amount-error')).toContainText(`Marta${tag} te debe ${money(200_000)}`);
  await expect(dialog.getByRole('button', { name: /^Recibir/ })).toBeDisabled();

  await dialog.getByLabel(/Monto que entregó/).fill('150000');
  const lines = dialog.getByTestId('abono-line');
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText(first.saleNumber);
  await expect(lines.nth(0)).toContainText(money(80_000));
  await expect(lines.nth(1)).toContainText(second.saleNumber);
  await expect(lines.nth(1)).toContainText(money(70_000));
  await expect(lines.nth(1)).toContainText(money(50_000));

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 900 });

  await dialog.getByRole('button', { name: `Recibir ${money(150_000)}` }).click();
  await expect(page.getByText(`Abono recibido: 2 abonos, uno en cada venta. Marta${tag} queda debiendo ${money(50_000)}.`)).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('account-balance')).toHaveText(money(50_000));
  await expect(page.getByTestId('account-debt')).toHaveCount(1);
  await expect(page.getByTestId('account-payment')).toHaveCount(3);
  expect([await paidInShift(first.id), await paidInShift(second.id)]).toEqual([
    [...before[0], 80_000],
    [...before[1], 70_000],
  ]);
});
