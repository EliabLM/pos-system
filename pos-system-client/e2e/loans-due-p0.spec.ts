import { expect, test } from '@playwright/test';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createPrismaClient } from '@pos/core/prisma-client';
import type { Prisma } from '@pos/core/prisma/browser';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';
import { createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
const today = businessDayKey(new Date());
const day = (offset: number) => new Date(`${addDaysToBusinessDay(today, offset)}T00:00:00.000Z`);
const pesos = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

let withPlan: ReportsBusiness | undefined;
let withoutPlan: ReportsBusiness | undefined;

type LoanData = Omit<Prisma.LoanUncheckedCreateInput, 'organizationId' | 'createdById' | 'loanDate'> & { loanDate: number };

const loan = (business: ReportsBusiness, data: LoanData) => {
  const { loanDate, ...rest } = data;
  return db.loan.create({
    data: { organizationId: business.organizationId, createdById: business.userId, ...rest, loanDate: day(loanDate) },
  });
};

test.beforeAll(async () => {
  withPlan = await createReportsBusiness(db);
  withoutPlan = await createReportsBusiness(db);
  await loan(withPlan, {
    lender: 'Don Efraín Rojas',
    principal: 1_000_000,
    loanDate: -30,
    planKind: 'EQUAL',
    planFrequency: 'DAILY',
    planInstallments: 60,
    planInstallment: 20_000,
    planTotal: 1_200_000,
    planFirstDate: day(-2),
    planMonthlyRate: 10,
  });
  await loan(withPlan, { lender: 'Marta Cárdenas', principal: 2_000_000, loanDate: 0 });
  await loan(withoutPlan, { lender: 'Marta Cárdenas', principal: 2_000_000, loanDate: 0 });
});

test.afterAll(async () => {
  if (withPlan) await removeReportsBusiness(db, withPlan);
  if (withoutPlan) await removeReportsBusiness(db, withoutPlan);
  await db.$disconnect();
});

test('P0 — el Panel muestra la tarjeta de Préstamos con lo vencido, la cuota de hoy y los próximos 7 días, y la abre', async ({ page }) => {
  if (!withPlan) throw new Error('falta el negocio de la prueba');
  await loginUI(page, withPlan.owner);

  const card = page.getByTestId('dashboard-loans');
  await expect(card).toBeVisible();
  await expect.poll(async () => pesos(await card.getByTestId('dashboard-loans-overdue').textContent())).toBe('$ 40.000');
  await expect(card).toContainText('2 cuotas de Don Efraín Rojas');
  expect(pesos(await card.getByTestId('dashboard-loans-today').textContent())).toBe('$ 20.000');
  expect(pesos(await card.getByTestId('dashboard-loans-upcoming-amount').textContent())).toBe('$ 160.000');
  await expect(card.getByTestId('dashboard-loans-line')).toHaveCount(1);
  await expect(card.getByTestId('dashboard-loans-line')).toContainText('8 cuotas diarias de $ 20.000');
  await expect(page.getByTestId('dashboard-accounts-payable')).toHaveCount(0);

  await expect(card.getByRole('link', { name: 'Ver préstamos' })).toHaveAttribute('href', '/dashboard/loans');
  await card.getByRole('link', { name: 'Ver préstamos' }).click();
  await expect(page).toHaveURL(/\/dashboard\/loans$/);
  await expect.poll(async () => pesos(await page.getByTestId('loans-overdue').textContent())).toBe('$ 40.000');
  expect(pesos(await page.getByTestId('loans-upcoming').textContent())).toBe('$ 160.000');
  await expect(page.getByTestId('loans-upcoming-card')).toContainText('8 cuotas diarias, hoy incluida');
});

test('P0 — la lista pone primero el préstamo con algo vencido y muestra su próxima cuota', async ({ page }) => {
  if (!withPlan) throw new Error('falta el negocio de la prueba');
  await loginUI(page, withPlan.owner);
  await page.goto('/dashboard/loans');

  const rows = page.getByTestId('loan-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Don Efraín Rojas');
  await expect(rows.first()).toContainText('Vencido $ 40.000');
  expect(pesos(await rows.first().getByTestId('loan-next-installment').textContent())).toBe('Hoy · $ 20.000');
  await expect(rows.last()).toContainText('Marta Cárdenas');

  await page.setViewportSize({ width: 390, height: 800 });
  const mobile = rows.first().getByTestId('loan-next-installment-mobile');
  await expect(mobile).toBeVisible();
  expect(pesos(await mobile.textContent())).toBe('Próxima cuota: Hoy · $ 20.000');
});

test('P0 — sin préstamos con plan la tarjeta no aparece en el Panel', async ({ page }) => {
  if (!withoutPlan) throw new Error('falta el negocio de la prueba');
  const summary = page.waitForResponse((response) => response.url().includes('/api/v1/loans/summary'));
  await loginUI(page, withoutPlan.owner);

  expect((await summary).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Panel' })).toBeVisible();
  await expect(page.getByTestId('dashboard-loans')).toHaveCount(0);
});

test.describe('negocio de la semilla con un préstamo con plan', () => {
  let demoLoanId: string | undefined;

  test.beforeAll(async () => {
    const owner = await db.user.findFirstOrThrow({
      where: { email: OWNER.email },
      select: { id: true, memberships: { select: { organizationId: true }, take: 1 } },
    });
    const organizationId = owner.memberships[0]?.organizationId;
    if (!organizationId) throw new Error('falta el negocio de la semilla');
    const loanDay = day(-30);
    const created = await db.loan.create({
      data: {
        organizationId,
        createdById: owner.id,
        lender: `Préstamo de la tarjeta ${Date.now()}`,
        principal: 100_000,
        loanDate: loanDay,
        planKind: 'EQUAL',
        planFrequency: 'DAILY',
        planInstallments: 10,
        planInstallment: 10_000,
        planTotal: 100_000,
        planFirstDate: day(-1),
      },
    });
    demoLoanId = created.id;
  });

  test.afterAll(async () => {
    if (demoLoanId) await db.loan.delete({ where: { id: demoLoanId } });
  });

  test('P0 — el propietario de ese negocio sí ve la tarjeta', async ({ page }) => {
    await loginUI(page, OWNER);
    await expect(page.getByTestId('dashboard-loans')).toBeVisible();
  });

  test('P0 — el administrador del mismo negocio no ve la tarjeta ni pide el resumen', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await loginUI(page, ADMIN);
    await page.waitForResponse((response) => response.url().includes('/api/v1/dashboard/kpis'));
    await expect(page.getByRole('heading', { name: 'Panel' })).toBeVisible();
    await expect(page.getByTestId('dashboard-loans')).toHaveCount(0);
    expect(requests.filter((url) => url.includes('/api/v1/loans'))).toEqual([]);
  });
});
