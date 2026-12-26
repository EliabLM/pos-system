import { expect, test, type Page } from '@playwright/test';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const RUN = Date.now();
const LENDER = `Abono diario E2E ${RUN}`;

test.describe.configure({ mode: 'serial' });
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const shown = (amount: number) => money.format(amount).replace(/\s/g, ' ');
const textOf = async (page: Page, testId: string) => ((await page.getByTestId(testId).textContent()) ?? '').replace(/\s/g, ' ');

const today = businessDayKey(new Date());
const firstDay = addDaysToBusinessDay(today, -22);
const oldestUnpaid = addDaysToBusinessDay(firstDay, 20);
let loanId = '';

test.beforeAll(async () => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const owner = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const cash = await db.paymentMethod.findFirstOrThrow({
    where: { organizationId: organization.id, name: 'Efectivo', isDeleted: false },
  });
  const loan = await db.loan.create({
    data: {
      organizationId: organization.id,
      lender: LENDER,
      principal: 1_000_000,
      loanDate: new Date(`${addDaysToBusinessDay(today, -23)}T00:00:00.000Z`),
      createdById: owner.id,
      planKind: 'EQUAL',
      planFrequency: 'DAILY',
      planInstallments: 60,
      planInstallment: 20_000,
      planTotal: 1_200_000,
      planFirstDate: new Date(`${firstDay}T00:00:00.000Z`),
      planMonthlyRate: 10,
    },
  });
  await db.loanPayment.create({
    data: {
      organizationId: organization.id,
      loanId: loan.id,
      paymentDate: new Date(`${addDaysToBusinessDay(today, -3)}T00:00:00.000Z`),
      amount: 400_000,
      interest: 66_660,
      paymentMethodId: cash.id,
      createdById: owner.id,
    },
  });
  loanId = loan.id;
});

test.afterAll(async () => {
  const payments = await db.loanPayment.findMany({ where: { loanId }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'loan_payment', targetId: { in: payments.map(({ id }) => id) } } });
  await db.auditLog.deleteMany({ where: { targetType: 'loan', targetId: loanId } });
  await db.loanPayment.deleteMany({ where: { loanId } });
  await db.loan.deleteMany({ where: { id: loanId } });
  await db.$disconnect();
});

test('P0 — el propietario abona a capital con el plan que queda y al borrar el abono vuelve el plan anterior', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto(`/dashboard/loans/${loanId}`);
  await expect(page.getByRole('heading', { name: LENDER })).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(666_660));

  await page.getByTestId('loan-actions').click();
  await page.getByRole('menuitem', { name: 'Abonar a capital' }).click();
  const dialog = page.getByRole('dialog', { name: 'Abonar a capital' });
  await dialog.getByLabel('Monto del abono').fill('300000');
  await dialog.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();

  const plan = dialog.getByTestId('loan-adjustment-plan');
  await expect(plan).toContainText(`Quedas debiendo ${shown(366_660)} de capital`);
  await expect(plan.getByLabel('Número de cuotas')).toHaveValue('22');
  await expect(plan.getByLabel('Valor de la cuota')).toHaveValue('$ 20.000');
  await expect(plan.getByLabel('Primera fecha')).toHaveValue(oldestUnpaid);
  await expect.poll(async () => ((await plan.getByTestId('loan-plan-preview').textContent()) ?? '').replace(/\s/g, ' ')).toContain(
    `Devuelves ${shown(440_000)}`,
  );
  await dialog.getByRole('button', { name: `Abonar ${shown(300_000)}` }).click();

  await expect(page.getByText(`Abono de ${shown(300_000)} guardado. Debes ${shown(366_660)} de capital.`)).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(366_660));
  await expect.poll(() => textOf(page, 'loan-detail-remaining')).toBe(shown(440_000));
  await expect(page.getByTestId('loan-plan-description')).toContainText('22 cuotas diarias');
  await expect(page.getByTestId('loan-payments')).toContainText('Abono a capital');

  const saved = await db.loan.findFirstOrThrow({ where: { id: loanId }, include: { payments: { orderBy: { createdAt: 'asc' } } } });
  expect([saved.planInstallments, saved.planTotal?.toNumber(), saved.planVersion]).toEqual([22, 440_000, 1]);
  expect(saved.payments.map((row) => [row.kind, row.amount.toNumber(), row.interest.toNumber()])).toEqual([
    ['PAYMENT', 400_000, 66_660],
    ['PREPAYMENT', 300_000, 0],
  ]);

  await page.getByRole('button', { name: /^Borrar el abono del/ }).click();
  const undo = page.getByRole('dialog', { name: '¿Borrar este abono?' });
  await undo.getByRole('button', { name: 'Borrar abono' }).click();

  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(666_660));
  await expect(page.getByTestId('loan-plan-description')).toContainText('60 cuotas diarias');
  await expect.poll(() => textOf(page, 'loan-detail-remaining')).toBe(shown(800_000));
  const restored = await db.loan.findFirstOrThrow({ where: { id: loanId } });
  expect([restored.planInstallments, restored.planVersion]).toEqual([60, 0]);
});
