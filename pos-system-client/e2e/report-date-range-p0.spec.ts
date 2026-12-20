import { test, expect, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const DAY = 86_400_000;
const bogotaDay = (daysAgo: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() - daysAgo * DAY));

const TODAY = bogotaDay(0);
const FROM = bogotaDay(20);
const TO = bogotaDay(10);
const SALES = [
  { at: `${bogotaDay(21)}T23:59:59-05:00`, total: 1_000_000 },
  { at: `${FROM}T00:00:00-05:00`, total: 20_000 },
  { at: `${TO}T23:59:59-05:00`, total: 300 },
  { at: `${bogotaDay(9)}T00:00:00-05:00`, total: 4_000_000 },
];
const INSIDE = /20\.300/;

const db = createPrismaClient();
let business: ReportsBusiness | undefined;

test.use({ timezoneId: 'Asia/Tokyo' });

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
  const where = { organizationId: business.organizationId };
  const { id: storeId } = await db.store.findFirstOrThrow({ where });
  const { id: sellerId } = await db.seller.findFirstOrThrow({ where });
  const { id: shiftId } = await db.cashShift.findFirstOrThrow({ where });
  const { id: customerId } = await db.customer.findFirstOrThrow({ where });
  const { id: paymentMethodId } = await db.paymentMethod.findFirstOrThrow({ where: { ...where, type: 'CASH' } });
  for (const [index, { at, total }] of SALES.entries()) {
    const date = new Date(at);
    const { id: saleId } = await db.sale.create({
      data: {
        ...where,
        storeId,
        sellerId,
        shiftId,
        customerId,
        userId: business.userId,
        saleNumber: `LR-9${String(index).padStart(5, '0')}`,
        subtotal: total,
        total,
        saleDate: date,
        paidDate: date,
      },
    });
    await db.salePayment.create({
      data: { ...where, saleId, shiftId, paymentMethodId, amount: total, paymentDate: date },
    });
  }
});

test.afterAll(async () => {
  if (business) await removeReportsBusiness(db, business);
  await db.$disconnect();
});

async function openReport(page: Page, path: string): Promise<void> {
  await page.goto(`/dashboard/reports${path}`);
  await expect(page.getByLabel('Desde')).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
}

async function chooseRange(page: Page, from: string, to: string): Promise<void> {
  await page.getByLabel('Desde').fill(from);
  await page.getByLabel('Hasta').fill(to);
}

const card = (page: Page, title: string) => page.locator('[data-slot="card"]').filter({ hasText: title }).first();

test('P0 reportes: un rango propio cuenta las ventas de los dos extremos y no las de fuera, y así se exporta', async ({ page }) => {
  await loginUI(page, business!.owner);
  await openReport(page, '/sales/detailed');

  await chooseRange(page, FROM, TO);

  await expect(card(page, 'Total Ventas')).toContainText('2 ventas');
  await expect(card(page, 'Ingresos Totales')).toContainText(INSIDE);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /excel/i }).click(),
  ]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await download.path());
  const rows: string[] = [];
  workbook.worksheets[0].eachRow((row) => rows.push(String(row.values)));
  const days = rows.filter((row) => /\d{2}\/\d{2}\/\d{4},1,/.test(row));
  const spanish = (day: string) => day.split('-').reverse().join('/');
  expect(days.map((row) => row.slice(1, 11)).sort()).toEqual([spanish(FROM), spanish(TO)].sort());

  const exported = await db.auditLog.findMany({
    where: { organizationId: business!.organizationId, metadata: { path: ['event'], equals: 'report.exported' } },
    select: { actorUserId: true, theme: true, newValues: true, metadata: true },
  });
  expect(exported).toEqual([
    {
      actorUserId: business!.userId,
      theme: 'BUSINESS',
      newValues: { report: 'sales.detailed', filters: { from: FROM, to: TO, period: 'day' } },
      metadata: { event: 'report.exported', channel: 'WEB' },
    },
  ]);

  await openReport(page, '/financial/cash-flow');
  await chooseRange(page, FROM, TO);
  await expect(card(page, 'Entradas de Efectivo')).toContainText(INSIDE);
});

test('P0 reportes: una fecha final que no sirve se explica en el campo y no vuelve a pedir el reporte', async ({ page }) => {
  await loginUI(page, business!.owner);
  await openReport(page, '/sales/detailed');
  await chooseRange(page, FROM, TO);
  await expect(card(page, 'Total Ventas')).toContainText('2 ventas');
  await page.waitForLoadState('networkidle');

  let requests = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST') requests += 1;
  });

  await page.getByLabel('Hasta').fill(bogotaDay(30));
  await expect(page.getByText('No puede ser anterior a la fecha inicial')).toBeVisible();
  await expect(page.getByLabel('Hasta')).toHaveAttribute('aria-invalid', 'true');

  await page.getByLabel('Hasta').fill(bogotaDay(-1));
  await expect(page.getByText('No puede ser posterior a hoy')).toBeVisible();

  await page.waitForTimeout(1_000);
  expect(requests).toBe(0);
  await expect(card(page, 'Total Ventas')).toContainText('2 ventas');
});

test('P0 reportes: un período fijo llena las dos fechas y queda marcado, también si se escriben a mano', async ({ page }) => {
  await loginUI(page, business!.owner);
  await openReport(page, '/sales/detailed');
  const week = page.getByRole('button', { name: 'Últimos 7 días' });

  await week.click();
  await expect(page.getByLabel('Desde')).toHaveValue(bogotaDay(6));
  await expect(page.getByLabel('Hasta')).toHaveValue(TODAY);
  await expect(week).toHaveAttribute('aria-pressed', 'true');

  await chooseRange(page, FROM, TO);
  await expect(week).toHaveAttribute('aria-pressed', 'false');

  await chooseRange(page, bogotaDay(6), TODAY);
  await expect(week).toHaveAttribute('aria-pressed', 'true');
});
