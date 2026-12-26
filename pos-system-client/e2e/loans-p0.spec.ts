import { expect, test, type Page } from '@playwright/test';
import { businessDayKey } from '@pos/core/business-day';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const RUN = Date.now();
const BANK = `Financiera E2E ${RUN}`;
const FAMILY = `Tía Marta E2E ${RUN}`;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const shown = (amount: number) => money.format(amount).replace(/\s/g, ' ');
const textOf = async (page: Page, testId: string) => ((await page.getByTestId(testId).textContent()) ?? '').replace(/\s/g, ' ');

test.afterAll(async () => {
  const where = { lender: { in: [BANK, FAMILY] } };
  const created = await db.loan.findMany({ where, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'loan', targetId: { in: created.map(({ id }) => id) } } });
  await db.loan.deleteMany({ where });
  await db.$disconnect();
});

const outstandingOf = async (organizationId: string) => {
  const loans = await db.loan.findMany({ where: { organizationId, isDeleted: false }, select: { principal: true } });
  return loans.reduce((sum, loan) => sum + loan.principal.toNumber(), 0);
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

test('P0 — el administrador no ve Préstamos en el menú', async ({ page }) => {
  await loginUI(page, ADMIN);
  await expect(page.getByRole('link', { name: 'Ventas', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Préstamos' })).toHaveCount(0);
});
