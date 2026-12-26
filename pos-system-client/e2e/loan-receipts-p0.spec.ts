import { expect, test } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const RUN = Date.now();
const LENDER = `Don Efraín Soportes ${RUN}`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const file = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });

test.afterAll(async () => {
  const loans = await db.loan.findMany({ where: { lender: LENDER }, select: { id: true } });
  const loanIds = loans.map(({ id }) => id);
  const payments = await db.loanPayment.findMany({ where: { loanId: { in: loanIds } }, select: { id: true } });
  const targetId = { in: [...loanIds, ...payments.map(({ id }) => id)] };
  const links = await db.paymentReceiptLink.findMany({ where: { targetId }, select: { receiptId: true } });
  await db.paymentReceiptLink.deleteMany({ where: { targetId } });
  await db.paymentReceipt.deleteMany({ where: { id: { in: links.map(({ receiptId }) => receiptId) } } });
  await db.auditLog.deleteMany({ where: { targetId } });
  await db.loanPayment.deleteMany({ where: { loanId: { in: loanIds } } });
  await db.loan.deleteMany({ where: { lender: LENDER } });
  await db.$disconnect();
});

test('P0 — registrar un préstamo con el pagaré, pagar una cuota con la foto del recibo y volver a verlas', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await loginUI(page, OWNER);

  await page.goto('/dashboard/loans/new');
  await page.getByLabel('¿Quién te prestó?').fill(LENDER);
  await page.getByLabel('Capital').fill('1000000');
  await page.getByTestId('loan-received-no').click();
  await expect(page.getByText('Pagaré o contrato').first()).toBeVisible();
  await page.getByTestId('receipt-input').setInputFiles([file('pagare-1.png')]);
  await expect(page.getByRole('button', { name: 'Quitar foto 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();

  await expect(page).toHaveURL(/\/dashboard\/loans\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: LENDER })).toBeVisible();
  const loan = await db.loan.findFirstOrThrow({ where: { lender: LENDER } });
  expect(await db.paymentReceiptLink.count({ where: { targetId: loan.id, targetType: 'LOAN' } })).toBe(1);

  await page.getByTestId('loan-pay').click();
  const pay = page.getByRole('dialog', { name: 'Registrar pago' });
  await pay.getByLabel('Monto').fill('20000');
  await pay.getByLabel('Intereses y otros cobros').fill('3333');
  await pay.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await expect(pay.getByText('0 de 3')).toBeVisible();
  await pay.getByTestId('receipt-input').setInputFiles([file('recibo-1.png'), file('recibo-2.png')]);
  await expect(pay.getByRole('button', { name: 'Quitar foto 2' })).toBeVisible();
  await pay.getByRole('button', { name: 'Quitar foto 2' }).click();
  await pay.getByRole('button', { name: /^Pagar / }).click();

  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  const payment = await db.loanPayment.findFirstOrThrow({ where: { loanId: loan.id } });
  expect(payment.amount.toNumber()).toBe(20_000);
  expect(await db.paymentReceiptLink.count({ where: { targetId: payment.id, targetType: 'LOAN_PAYMENT' } })).toBe(1);

  await page.reload();
  await page.getByTestId('loan-payment-receipts').first().click();
  const receipts = page.getByRole('dialog', { name: 'Soporte del pago', exact: true });
  await expect(receipts.getByText('Toca una foto para verla en grande. Agregar o quitar queda en la Bitácora.')).toBeVisible();
  await receipts.getByRole('button', { name: 'Ver foto 1 del soporte' }).click();
  const viewer = page.getByRole('dialog', { name: /· 1 de 1$/ });
  const photo = viewer.getByRole('img', { name: 'Soporte de pago, foto 1' });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(1);
  const src = (await photo.getAttribute('src')) ?? '';
  expect(src).toMatch(/^\/api\/v1\/payment-receipts\/[0-9a-f-]{36}$/);

  const seen = await page.request.get(src);
  expect(seen.status()).toBe(200);
  expect(seen.headers()['cache-control']).toBe('private, no-store');
  const stranger = await browser.newContext();
  expect((await stranger.request.get(new URL(src, page.url()).href)).status()).toBe(401);
  await stranger.close();
});

test('P0 — Pagar todo con foto no muestra errores mientras sube la foto y el aviso de fotos habla del préstamo', async ({ page }) => {
  test.setTimeout(120_000);
  const { id: organizationId } = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const { id: createdById } = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const loan = await db.loan.create({
    data: { organizationId, createdById, lender: LENDER, principal: 500_000, loanDate: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) },
  });
  await loginUI(page, OWNER);

  await page.goto(`/dashboard/loans/${loan.id}`);
  await page.getByTestId('receipt-input').setInputFiles([file('a.png'), file('b.png'), file('c.png'), file('d.png')]);
  await expect(page.getByTestId('receipt-overflow')).toHaveText('1 foto no entró: un préstamo lleva máximo 3 fotos.');
  await expect.poll(() => db.paymentReceiptLink.count({ where: { targetId: loan.id } }), { timeout: 30_000 }).toBe(3);
  await page.route('**/api/v1/payment-receipts', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.reload();

  await page.getByRole('button', { name: 'Más acciones' }).click();
  await page.getByRole('menuitem', { name: 'Pagar todo' }).click();
  const payOff = page.getByRole('dialog', { name: 'Pagar todo' });
  await payOff.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await payOff.getByLabel('Intereses y otros cobros').fill('0');
  await payOff.getByTestId('receipt-input').setInputFiles([file('recibo.png')]);
  await payOff.getByRole('button', { name: /^Pagar / }).click();

  await expect(page.getByText('Pagaré o contrato').first()).toBeVisible();
  await expect.poll(() => db.loanPayment.count({ where: { loanId: loan.id, isDeleted: false } })).toBe(1);
  await page.waitForTimeout(1500);
  const saved = page.getByRole('dialog', { name: 'Pago registrado' });
  await expect(saved).toBeVisible();
  expect(await page.getByText(/no puede pasar del capital|Escribe el monto del pago/).count()).toBe(0);
  await expect(saved).toBeHidden({ timeout: 30_000 });
});
