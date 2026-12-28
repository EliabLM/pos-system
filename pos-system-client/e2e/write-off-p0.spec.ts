import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

test('P0 saldo perdido: el propietario da por perdidos $80.000 de una venta, sin abonos mientras siga perdido, y lo deshace', async ({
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
  const luis = (await call('POST', '/customers', { firstName: `Luis${tag}`, lastName: 'Herrera' }, true)) as { id: string };
  const product = (await call('POST', '/products', { name: `Taladro perdido ${tag}`, costPrice: 65_000, salePrice: 100_000, currentStock: 10 })) as {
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
  const stockOf = async () => ((await call('GET', `/products/${product.id}`)) as { currentStock: number }).currentStock;
  const stockBefore = await stockOf();

  await page.goto(`/dashboard/accounts-receivable/${luis.id}`);
  await expect(page.getByTestId('account-balance')).toHaveText(money(80_000));
  await page.getByRole('button', { name: `Acciones de ${sale.saleNumber}` }).click();
  await page.getByRole('menuitem', { name: 'Dar por perdido' }).click();

  const dialog = page.getByTestId('write-off-dialog');
  await expect(dialog.getByRole('heading', { name: `Dar por perdido el saldo de ${sale.saleNumber}` })).toBeVisible();
  await expect(dialog.getByTestId('write-off-loss')).toHaveText(money(80_000));
  await expect(dialog).toContainText(money(120_000));
  await expect(dialog).toContainText('El stock no vuelve.');
  await dialog.getByRole('button', { name: `Dar por perdido ${money(80_000)}` }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Escribe el motivo: te ayuda a recordar qué pasó.');
  await dialog.getByLabel('Motivo').fill('Se fue de la ciudad y no contesta el teléfono.');
  await dialog.getByRole('button', { name: `Dar por perdido ${money(80_000)}` }).click();

  const marked = page.locator('[data-sonner-toast]').filter({ hasText: `Saldo de ${sale.saleNumber} dado por perdido: ${money(80_000)}. El stock no cambió.` });
  await expect(marked).toBeVisible();
  await expect(marked.getByRole('button', { name: 'Deshacer' })).toBeVisible();
  await expect(page.getByTestId('account-no-debts')).toBeVisible();
  expect(await stockOf()).toBe(stockBefore);

  await page.getByTestId('account-payment').filter({ hasText: sale.saleNumber }).click();
  const banner = page.getByTestId('written-off-banner');
  await expect(banner).toContainText('Saldo perdido desde el');
  await expect(banner).toContainText(money(80_000));
  await expect(banner).toContainText('«Se fue de la ciudad y no contesta el teléfono.»');
  await expect(page.getByTestId('sale-written-off-badge')).toHaveText('Saldo perdido');
  await expect(page.getByTestId('written-off-abono-notice')).toHaveText(
    'Mientras siga perdido no recibe abonos. Para cobrarlo, el propietario deshace la marca.',
  );
  await expect(page.getByRole('button', { name: 'Registrar abono' })).toHaveCount(0);

  await page.getByRole('button', { name: /^Editar abono de / }).first().click();
  const edit = page.getByRole('dialog', { name: 'Editar abono' });
  await edit.getByLabel(/Monto/).fill('999999');
  await expect(edit).toContainText('Mientras siga perdido, el abono puede bajar pero no subir.');
  await edit.getByRole('button', { name: 'Cancelar' }).click();

  await banner.getByRole('button', { name: 'Deshacer' }).click();
  const undo = page.getByTestId('undo-write-off-dialog');
  await expect(undo).toContainText(`vuelve a deber ${money(80_000)} de ${sale.saleNumber},`);
  await expect(undo).toContainText('vencidos desde el 10 nov');
  await expect(undo).not.toContainText('Pérdidas y ganancias');
  await undo.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByText(`${sale.saleNumber} vuelve a deber ${money(80_000)}.`)).toBeVisible();
  await expect(banner).toHaveCount(0);
  await page.keyboard.press('Escape');

  await expect(page.getByTestId('account-debt')).toHaveCount(1);
  await expect(page.getByTestId('account-balance')).toHaveText(money(80_000));
});
