import { expect, test, type Page } from '@playwright/test';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { interestOnlyDates } from '@pos/core/loan-plan';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const RUN = Date.now();
const BANK = `Financiera E2E ${RUN}`;
const FAMILY = `Tía Marta E2E ${RUN}`;
const LENDER = `Don Efraín E2E ${RUN}`;
const DAILY = `Prestamista diario E2E ${RUN}`;
const INTEREST = `Solo intereses E2E ${RUN}`;
const CLOSING = `Cierre sin intereses E2E ${RUN}`;

test.describe.configure({ mode: 'serial' });
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const shown = (amount: number) => money.format(amount).replace(/\s/g, ' ');
const textOf = async (page: Page, testId: string) => ((await page.getByTestId(testId).textContent()) ?? '').replace(/\s/g, ' ');

test.afterAll(async () => {
  const where = { lender: { in: [BANK, FAMILY, LENDER, DAILY, INTEREST, CLOSING] } };
  const created = await db.loan.findMany({ where, select: { id: true } });
  const loanIds = created.map(({ id }) => id);
  const payments = await db.loanPayment.findMany({ where: { loanId: { in: loanIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'loan_payment', targetId: { in: payments.map(({ id }) => id) } } });
  await db.auditLog.deleteMany({ where: { targetType: 'loan', targetId: { in: loanIds } } });
  await db.loanPayment.deleteMany({ where: { loanId: { in: loanIds } } });
  await db.loan.deleteMany({ where });
  await db.$disconnect();
});

const outstandingOf = async (organizationId: string) => {
  const loans = await db.loan.findMany({
    where: { organizationId, isDeleted: false },
    select: { principal: true, payments: { where: { isDeleted: false }, select: { amount: true, interest: true } } },
  });
  return loans.reduce(
    (sum, loan) =>
      sum + loan.principal.toNumber() - loan.payments.reduce((paid, row) => paid + row.amount.toNumber() - row.interest.toNumber(), 0),
    0,
  );
};

test('P0 — el propietario registra un préstamo con entrada y descuento, y otro sin entrada', async ({ page }) => {
  const today = businessDayKey(new Date());
  const { id: organizationId } = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const previous = await outstandingOf(organizationId);

  await loginUI(page, OWNER);
  await page.getByRole('link', { name: 'Préstamos' }).click();
  await expect(page).toHaveURL(/\/dashboard\/loans$/);
  await page.getByRole('link', { name: 'Registrar préstamo' }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/loans\/new$/);

  await page.getByLabel('¿Quién te prestó?').fill(BANK);
  await page.getByLabel('Capital').fill('10000000');
  await expect(page.getByLabel('Fecha del préstamo')).toHaveValue(today);
  await page.getByLabel('Nota (opcional)').fill('Crédito de libre inversión');
  await expect(page.getByTestId('loan-received-yes')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Transferencia' }).click();
  await page.getByRole('button', { name: 'Me entregaron menos de lo prestado' }).click();
  await page.getByLabel('Plata que te entregaron').fill('9800000');
  await expect(page.getByTestId('loan-deducted')).toContainText('Te descontaron');
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();

  await expect(page).toHaveURL(/\/dashboard\/loans\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: BANK })).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(10_000_000));
  await expect(page.getByTestId('loan-detail-entry')).toContainText('Transferencia');

  const bank = await db.loan.findFirstOrThrow({ where: { lender: BANK }, include: { paymentMethod: { select: { name: true } } } });
  expect(bank).toMatchObject({ organizationId, notes: 'Crédito de libre inversión', paymentMethod: { name: 'Transferencia' } });
  expect(bank.principal.toNumber()).toBe(10_000_000);
  expect(bank.disbursedAmount?.toNumber()).toBe(9_800_000);
  expect(bank.disbursedOn?.toISOString().slice(0, 10)).toBe(today);
  expect(await db.auditLog.count({ where: { targetType: 'loan', targetId: bank.id } })).toBe(1);

  await page.getByRole('link', { name: 'Préstamos', exact: true }).first().click();
  await page.getByRole('link', { name: 'Registrar préstamo' }).first().click();
  const lender = page.getByLabel('¿Quién te prestó?');
  await lender.fill(`Financiera E2E ${RUN}`.slice(0, -2));
  await expect(page.getByRole('option', { name: new RegExp(BANK) })).toBeVisible();
  await lender.press('ArrowDown');
  await expect(page.getByRole('option', { name: new RegExp(BANK) })).toHaveAttribute('aria-selected', 'true');
  await lender.press('Enter');
  await expect(lender).toHaveValue(BANK);
  await expect(lender).toHaveAttribute('aria-expanded', 'false');
  await lender.fill(FAMILY);
  await page.getByLabel('Capital').fill('1500000');
  await page.getByTestId('loan-received-no').click();
  await expect(page.getByRole('combobox', { name: 'Medio de pago' })).toHaveCount(0);
  await expect.poll(() => textOf(page, 'loan-owed')).toBe(`Debes ${shown(1_500_000)}`);
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();

  await expect(page.getByRole('heading', { name: FAMILY })).toBeVisible();
  await expect(page.getByTestId('loan-detail-entry')).toHaveText('No');
  const family = await db.loan.findFirstOrThrow({ where: { lender: FAMILY } });
  expect([family.disbursedOn, family.paymentMethodId, family.disbursedAmount]).toEqual([null, null, null]);
  expect(family.principal.toNumber()).toBe(1_500_000);

  await page.goto('/dashboard/loans');
  await expect.poll(() => textOf(page, 'loans-outstanding')).toBe(shown(previous + 11_500_000));
  await expect(page.getByTestId('loan-row').filter({ hasText: BANK })).toContainText(shown(10_000_000));
  await expect(page.getByTestId('loan-row').filter({ hasText: FAMILY })).toContainText(shown(1_500_000));
});

test('P0 — el propietario paga una parte del préstamo y luego Pagar todo lo deja pagado', async ({ page }) => {
  const today = businessDayKey(new Date());
  const { id: organizationId } = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const { id: createdById } = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const loan = await db.loan.create({
    data: { organizationId, createdById, lender: LENDER, principal: 1_000_000, loanDate: new Date(`${today}T00:00:00.000Z`) },
  });

  await loginUI(page, OWNER);
  await page.goto(`/dashboard/loans/${loan.id}`);
  await expect(page.getByRole('heading', { name: LENDER })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Más acciones' })).toBeVisible();

  await page.getByTestId('loan-pay').click();
  const pay = page.getByRole('dialog', { name: 'Registrar pago' });
  await pay.getByLabel('Monto').fill('20000');
  await pay.getByLabel('Intereses y otros cobros').fill('3333');
  await expect(pay.getByLabel('Capital')).toHaveValue('$ 16.667');
  await expect(pay.getByLabel('Fecha')).toHaveValue(today);
  await pay.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await pay.getByRole('button', { name: `Pagar ${shown(20_000)}` }).click();

  await expect(page.getByText(`Pago de ${shown(20_000)} guardado. Capital que debes: ${shown(983_333)}.`)).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(983_333));
  await expect.poll(() => textOf(page, 'loan-detail-interest')).toBe(shown(3_333));
  await expect(page.getByTestId('loan-payment-row')).toHaveCount(1);

  await page.getByRole('button', { name: 'Más acciones' }).click();
  await page.getByRole('menuitem', { name: 'Pagar todo' }).click();
  const payOff = page.getByRole('dialog', { name: 'Pagar todo' });
  await expect.poll(() => textOf(page, 'loan-payoff-outstanding')).toBe(shown(983_333));
  await payOff.getByLabel('Intereses y otros cobros').fill('40000');
  await expect.poll(() => textOf(page, 'loan-payoff-total')).toBe(shown(1_023_333));
  await payOff.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await payOff.getByRole('button', { name: `Pagar ${shown(1_023_333)}` }).click();

  await expect(page.getByText(`Pago de ${shown(1_023_333)} guardado. El préstamo quedó pagado.`)).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(0));
  await expect(page.getByTestId('loan-payment-row')).toHaveCount(2);
  await expect(page.getByText('Pagado', { exact: true })).toBeVisible();
  await expect(page.getByTestId('loan-pay')).toBeDisabled();

  const saved = await db.loanPayment.findMany({ where: { loanId: loan.id, isDeleted: false }, orderBy: { createdAt: 'asc' } });
  expect(saved.map((row) => [row.amount.toNumber(), row.interest.toNumber()])).toEqual([
    [20_000, 3_333],
    [1_023_333, 40_000],
  ]);
  expect(await db.auditLog.count({ where: { targetType: 'loan_payment', targetId: { in: saved.map(({ id }) => id) } } })).toBe(2);
});

test('P0 — Pagar todo propone el medio del último pago y con los intereses vacíos paga el capital que debes', async ({ page }) => {
  const today = businessDayKey(new Date());
  const { id: organizationId } = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const { id: createdById } = await db.user.findFirstOrThrow({ where: { email: OWNER.email } });
  const method = await db.paymentMethod.findFirstOrThrow({ where: { organizationId, name: 'Efectivo', isDeleted: false } });
  const loan = await db.loan.create({
    data: { organizationId, createdById, lender: CLOSING, principal: 500_000, loanDate: new Date(`${today}T00:00:00.000Z`) },
  });
  await db.loanPayment.create({
    data: {
      organizationId,
      createdById,
      loanId: loan.id,
      amount: 100_000,
      interest: 20_000,
      paymentDate: new Date(`${today}T00:00:00.000Z`),
      paymentMethodId: method.id,
    },
  });

  await loginUI(page, OWNER);
  await page.goto(`/dashboard/loans/${loan.id}`);
  await expect(page.getByRole('heading', { name: CLOSING })).toBeVisible();
  await page.getByRole('button', { name: 'Más acciones' }).click();
  await page.getByRole('menuitem', { name: 'Pagar todo' }).click();
  const payOff = page.getByRole('dialog', { name: 'Pagar todo' });

  await expect(payOff.getByRole('combobox', { name: 'Medio de pago' })).toContainText('Efectivo');
  await expect.poll(() => textOf(page, 'loan-payoff-outstanding')).toBe(shown(420_000));
  await expect.poll(() => textOf(page, 'loan-payoff-total')).toBe(shown(420_000));
  await payOff.getByRole('button', { name: `Pagar ${shown(420_000)}` }).click();

  await expect(page.getByText(`Pago de ${shown(420_000)} guardado. El préstamo quedó pagado.`)).toBeVisible();
  const saved = await db.loanPayment.findMany({ where: { loanId: loan.id, isDeleted: false }, orderBy: { createdAt: 'asc' } });
  expect(saved.map((row) => [row.amount.toNumber(), row.interest.toNumber(), row.paymentMethodId])).toEqual([
    [100_000, 20_000, method.id],
    [420_000, 0, method.id],
  ]);
});

test('P0 — el propietario registra un préstamo diario con tasa y paga una cuota', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.goto('/dashboard/loans/new');
  await page.getByLabel('¿Quién te prestó?').fill(DAILY);
  await page.getByLabel('Capital').fill('1000000');
  await page.getByTestId('loan-received-no').click();
  await page.getByTestId('loan-plan-equal').click();
  await page.getByTestId('loan-plan-frequency-DAILY').click();
  await page.getByLabel('Número de cuotas').fill('60');
  const rate = page.getByLabel('Tasa mensual');
  await rate.pressSequentially('2.5');
  await expect(rate).toHaveValue('2,5 %');
  await rate.fill('10');
  await expect(page.getByLabel('Valor de la cuota')).toHaveValue('$ 20.000');
  await expect.poll(() => textOf(page, 'loan-plan-preview')).toContain(`Devuelves ${shown(1_200_000)}`);
  await expect.poll(() => textOf(page, 'loan-plan-preview')).toContain(`Cada una: ${shown(16_667)} de capital y ${shown(3_333)} de intereses.`);
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();

  await expect(page.getByRole('heading', { name: DAILY })).toBeVisible();
  await expect(page.getByTestId('loan-plan-description')).toContainText('60 cuotas diarias');
  await expect.poll(() => textOf(page, 'loan-detail-remaining')).toBe(shown(1_200_000));

  await page.getByRole('button', { name: 'Pagar cuota' }).click();
  const pay = page.getByRole('dialog', { name: 'Pagar cuota' });
  await expect(pay.getByLabel('Monto')).toHaveValue('$ 20.000');
  await expect(pay.getByLabel('Intereses y otros cobros')).toHaveValue('$ 3.333');
  await expect(pay.getByLabel('Capital')).toHaveValue('$ 16.667');
  await expect(pay.getByTestId('loan-payment-covers')).toContainText('por venir');
  await pay.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await pay.getByRole('button', { name: `Pagar ${shown(20_000)}` }).click();

  await expect(page.getByText(`Pago de ${shown(20_000)} guardado. Capital que debes: ${shown(983_333)}.`)).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-outstanding')).toBe(shown(983_333));
  await expect.poll(() => textOf(page, 'loan-detail-remaining')).toBe(shown(1_180_000));
  await expect(page.getByTestId('loan-installment').first()).toHaveAttribute('data-status', 'PAID');

  const saved = await db.loan.findFirstOrThrow({ where: { lender: DAILY }, include: { payments: true } });
  expect([saved.planFrequency, saved.planInstallments, saved.planInstallment?.toNumber(), saved.planTotal?.toNumber()]).toEqual([
    'DAILY',
    60,
    20_000,
    1_200_000,
  ]);
  expect(saved.planMonthlyRate?.toNumber()).toBe(10);
  expect(saved.payments.map((row) => [row.amount.toNumber(), row.interest.toNumber()])).toEqual([[20_000, 3_333]]);
});

test('P0 — el propietario registra un plan de solo intereses y paga la primera cuota', async ({ page }) => {
  const today = businessDayKey(new Date());
  const firstDate = addDaysToBusinessDay(today, 10);
  const finalDate = addDaysToBusinessDay(today, 150);
  const count = interestOnlyDates({ frequency: 'MONTHLY', firstDate, finalDate }).length;
  const total = 10_000_000 + 300_000 * count;

  await loginUI(page, OWNER);
  await page.goto('/dashboard/loans/new');
  await page.getByLabel('¿Quién te prestó?').fill(INTEREST);
  await page.getByLabel('Capital').fill('10000000');
  await page.getByTestId('loan-received-no').click();
  await page.getByTestId('loan-plan-interest-only').click();
  await page.getByLabel('Intereses por cuota').fill('300000');
  await page.getByLabel('Primera fecha').fill(firstDate);
  await page.getByLabel('Fecha final').fill(finalDate);
  await expect.poll(() => textOf(page, 'loan-plan-preview')).toContain(`Devuelves ${shown(total)}`);
  await expect
    .poll(() => textOf(page, 'loan-plan-preview'))
    .toContain(`${shown(300_000 * count)} de intereses en ${count} cuotas de ${shown(300_000)}.`);
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();

  await expect(page.getByRole('heading', { name: INTEREST })).toBeVisible();
  await expect(page.getByTestId('loan-plan-description')).toContainText('El capital completo se paga el');
  await expect.poll(() => textOf(page, 'loan-detail-remaining')).toBe(shown(total));
  await expect(page.getByTestId('loan-installment').last()).toContainText('Última: capital completo');

  await page.getByRole('button', { name: 'Pagar cuota' }).click();
  const pay = page.getByRole('dialog', { name: 'Pagar cuota' });
  await expect(pay.getByLabel('Monto')).toHaveValue('$ 300.000');
  await expect(pay.getByLabel('Intereses y otros cobros')).toHaveValue('$ 300.000');
  await expect(pay.getByLabel('Capital')).toHaveValue('');
  await pay.getByRole('combobox', { name: 'Medio de pago' }).click();
  await page.getByRole('option', { name: 'Efectivo' }).click();
  await pay.getByRole('button', { name: `Pagar ${shown(300_000)}` }).click();

  await expect(page.getByText(`Pago de ${shown(300_000)} guardado. Capital que debes: ${shown(10_000_000)}.`)).toBeVisible();
  await expect.poll(() => textOf(page, 'loan-detail-remaining')).toBe(shown(total - 300_000));
  await expect(page.getByTestId('loan-installment').first()).toHaveAttribute('data-status', 'PAID');

  const saved = await db.loan.findFirstOrThrow({ where: { lender: INTEREST }, include: { payments: true } });
  expect([saved.planKind, saved.planInstallments, saved.planInstallment?.toNumber(), saved.planTotal]).toEqual([
    'INTEREST_ONLY',
    count,
    300_000,
    null,
  ]);
  expect(saved.planFinalDate?.toISOString().slice(0, 10)).toBe(finalDate);
  expect(saved.payments.map((row) => [row.amount.toNumber(), row.interest.toNumber()])).toEqual([[300_000, 300_000]]);
});

test('P0 — el administrador no ve Préstamos en el menú', async ({ page }) => {
  await loginUI(page, ADMIN);
  await expect(page.getByRole('link', { name: 'Ventas', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Préstamos' })).toHaveCount(0);
});
