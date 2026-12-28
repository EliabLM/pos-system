import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

const bogotaDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + offsetDays * 86_400_000));

test('P0 cobrar por WhatsApp: el mensaje con las cifras, el enlace con 57, el segundo del día advierte y sin celular no hay botón', async ({
  page,
  context,
}) => {
  await context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'wa' }));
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
  const product = (await call('POST', '/products', { name: `Arroz cobro ${tag}`, costPrice: 1000, salePrice: 10_000, currentStock: 100 })) as {
    id: string;
  };
  const customer = async (firstName: string, document: string, phone?: string) =>
    (await call('POST', '/customers', { firstName, lastName: 'Cobro', document, documentType: 'CC', ...(phone ? { phone } : {}) }, true)) as {
      id: string;
    };
  const owe = (customerId: string, dueDate: string, quantity: number) =>
    call(
      'POST',
      '/sales',
      {
        sellerId: seller.id,
        customerId,
        status: 'CREDIT',
        dueDate,
        saleDate: '2026-01-05T10:00:00-05:00',
        items: [{ productId: product.id, quantity }],
        payments: [],
      },
      true,
    );
  const rosa = await customer(`Rosa${tag}`, `7${tag}1`, '300 111 2233');
  const sinCelular = await customer(`Sara${tag}`, `7${tag}2`);
  await owe(rosa.id, '2026-01-20', 18);
  await owe(rosa.id, bogotaDay(30), 12);
  await owe(sinCelular.id, bogotaDay(5), 4);

  await page.goto(`/dashboard/accounts-receivable/${sinCelular.id}`);
  await expect(page.getByTestId('collection-no-phone')).toContainText('agrégale un celular de 10 dígitos en su ficha');
  await expect(page.getByTestId('collection-button')).toHaveCount(0);

  await page.goto(`/dashboard/accounts-receivable/${rosa.id}`);
  await page.getByTestId('collection-button').click();
  const dialog = page.getByTestId('collection-dialog');
  await expect(dialog.getByTestId('collection-recipient')).toContainText('+57 300 111 2233');
  await expect(dialog.getByTestId('collection-message')).toContainText(`Hola, Rosa${tag}. Le escribimos de`);
  await expect(dialog.getByTestId('collection-message')).toContainText('Tiene un saldo de $');
  await expect(dialog.getByTestId('collection-message')).toContainText('están vencidos desde el 20 de enero');

  const popup = context.waitForEvent('page');
  await dialog.getByTestId('collection-open').click();
  const opened = await popup;
  expect(opened.url()).toMatch(/^https:\/\/wa\.me\/573001112233\?text=Hola%2C%20Rosa/);
  await expect(page.getByText(`Se abrió WhatsApp con el mensaje para Rosa${tag}.`)).toBeVisible();
  await opened.close();

  await page.getByTestId('collection-button').click();
  await expect(page.getByTestId('collection-warning-ALREADY_OPENED')).toContainText(`Hoy ya se abrió un mensaje para Rosa${tag}.`);
  await expect(page.getByTestId('collection-open')).toHaveText('Abrir de todos modos');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('collection-dialog')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('collection-button').click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});

test('P0 cobrar por WhatsApp: si falla el mensaje se ve el error con Reintentar y no se habilita abrir con datos viejos; si falla anotar, avisa', async ({
  page,
  context,
}) => {
  await context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'wa' }));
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
  const product = (await call('POST', '/products', { name: `Arroz error ${tag}`, costPrice: 1000, salePrice: 10_000, currentStock: 100 })) as {
    id: string;
  };
  const luz = (await call('POST', '/customers', { firstName: `Luz${tag}`, lastName: 'Cobro', document: `6${tag}`, documentType: 'CC', phone: '3201112233' }, true)) as {
    id: string;
  };
  await call(
    'POST',
    '/sales',
    {
      sellerId: seller.id,
      customerId: luz.id,
      status: 'CREDIT',
      dueDate: bogotaDay(10),
      saleDate: '2026-01-05T10:00:00-05:00',
      items: [{ productId: product.id, quantity: 3 }],
      payments: [],
    },
    true,
  );
  const pattern = '**/collection-message';

  await page.route(pattern, (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { title: 'Error' } }) : route.fallback()));
  await page.goto(`/dashboard/accounts-receivable/${luz.id}`);
  await expect(page.getByTestId('collection-error')).toContainText('No se pudo preparar el mensaje de cobro.');
  await expect(page.getByTestId('collection-button')).toHaveCount(0);
  await page.unroute(pattern);
  await page.getByTestId('collection-error').getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByTestId('collection-button')).toBeVisible();

  let gets = 0;
  await page.route(pattern, (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    gets += 1;
    return gets >= 1 ? route.fulfill({ status: 500, json: { title: 'Error' } }) : route.fallback();
  });
  await page.getByTestId('collection-button').click();
  const dialog = page.getByTestId('collection-dialog');
  await expect(dialog).toContainText('No se pudo preparar el mensaje de cobro.');
  await expect(dialog.getByTestId('collection-open')).toBeDisabled();
  await expect(dialog.getByTestId('collection-message')).toHaveCount(0);
  await page.unroute(pattern);
  await dialog.getByRole('button', { name: 'Reintentar' }).click();
  await expect(dialog.getByTestId('collection-open')).toBeEnabled();

  await page.route('**/collection-message/opened', (route) => route.fulfill({ status: 500, json: { title: 'Error' } }));
  const popup = context.waitForEvent('page');
  await dialog.getByTestId('collection-open').click();
  expect((await popup).url()).toMatch(/^https:\/\/wa\.me\/573201112233\?text=/);
  await expect(page.getByText('Se abrió WhatsApp, pero no se pudo anotar que se escribió hoy.')).toBeVisible();
});
