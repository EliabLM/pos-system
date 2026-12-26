import { expect, test, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });
const amountOf = async (page: Page, testId: string): Promise<number> => {
  const text = (await page.getByTestId(testId).textContent()) ?? '';
  return Number(text.replace(/[^\d-]/g, ''));
};
const today = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
});

test.afterAll(async () => {
  if (business) await removeReportsBusiness(db, business);
  await db.$disconnect();
});

test('P0 — un préstamo con descuento y un pago salen en su línea y solo los intereses restan de la ganancia', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  await loginUI(page, business.owner);
  await page.goto('/dashboard/reports/financial/profit-loss');
  await expect(page.getByTestId('profit-loss-net-profit')).toBeVisible();
  const netBefore = await amountOf(page, 'profit-loss-net-profit');
  await expect(page.getByTestId('profit-loss-loan-interest')).toHaveCount(0);

  const cash = await db.paymentMethod.findFirstOrThrow({
    where: { organizationId: business.organizationId, name: 'Efectivo' },
  });
  const date = new Date(`${today()}T00:00:00.000Z`);
  const loan = await db.loan.create({
    data: {
      organizationId: business.organizationId,
      lender: 'Banco de prueba',
      principal: 10_000_000,
      loanDate: date,
      disbursedOn: date,
      disbursedAmount: 9_800_000,
      paymentMethodId: cash.id,
      createdById: business.userId,
    },
  });
  await db.loanPayment.create({
    data: {
      organizationId: business.organizationId,
      loanId: loan.id,
      paymentDate: date,
      amount: 1_000_000,
      interest: 200_000,
      paymentMethodId: cash.id,
      createdById: business.userId,
    },
  });

  await page.goto('/dashboard/reports/financial/profit-loss');
  await expect(page.getByTestId('profit-loss-loan-interest')).toHaveText(money.format(400_000));
  expect(await amountOf(page, 'profit-loss-net-profit')).toBe(netBefore - 400_000);

  await page.goto('/dashboard/reports/financial/cash-flow');
  await expect(page.getByTestId('cash-flow-loan-inflows')).toHaveText(money.format(9_800_000));
  await expect(page.getByTestId('cash-flow-loan-payments')).toHaveText(money.format(1_000_000));
});
