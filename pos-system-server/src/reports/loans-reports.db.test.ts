import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const REPORTS = '/api/v1/reports/financial';
const NOV = { from: '2026-11-01', to: '2026-11-15' };
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe('préstamos en los reportes financieros (#833)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let storeId: string;

  const get = async (report: 'cash-flow' | 'profit-loss', query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${report}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${REPORTS}/${report}`);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-prestamos-reportes');
    beta = await fixtures.createTenant('beta-prestamos-reportes');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    storeId = alpha.store.id;

    const organizationId = alpha.organization.id;
    const cash = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    const card = (await db.paymentMethod.create({ data: { organizationId, name: 'Tarjeta', type: 'CARD' } })).id;
    const createdById = alpha.owner.id;

    const seller = await db.seller.create({ data: { organizationId, name: 'Ana' } });
    const product = await db.product.create({
      data: { organizationId, name: 'Pan', costPrice: 60_000, salePrice: 100_000, currentStock: 10 },
    });
    const register = await db.cashRegister.create({ data: { organizationId, storeId, name: 'Caja 1' } });
    const shift = await db.cashShift.create({
      data: { organizationId, cashRegisterId: register.id, openedById: alpha.admin.id, base: 0 },
    });
    await db.sale.create({
      data: {
        organizationId,
        storeId,
        shiftId: shift.id,
        userId: alpha.admin.id,
        sellerId: seller.id,
        saleNumber: 'F-1',
        subtotal: 100_000,
        total: 100_000,
        status: 'PAID',
        saleDate: new Date('2026-11-03T10:00:00-05:00'),
        saleItems: {
          create: [{ productId: product.id, quantity: 1, unitPrice: 100_000, unitCost: 60_000, subtotal: 100_000 }],
        },
        salePayments: {
          create: [
            { paymentMethodId: cash, shiftId: shift.id, amount: 100_000, paymentDate: new Date('2026-11-03T10:00:00-05:00') },
          ],
        },
      },
    });
    const category = await db.expenseCategory.create({ data: { organizationId, name: 'Arriendo' } });
    await db.expense.create({
      data: {
        organizationId,
        expenseDate: day('2026-11-04'),
        categoryId: category.id,
        amount: 10_000,
        paymentMethodId: cash,
        storeId: null,
        createdById,
      },
    });

    const loan = (data: {
      lender: string;
      principal: number;
      loanDate: string;
      entry?: { amount: number; date: string; methodId: string };
      isDeleted?: boolean;
    }) =>
      db.loan.create({
        data: {
          organizationId,
          lender: data.lender,
          principal: data.principal,
          loanDate: day(data.loanDate),
          disbursedOn: data.entry ? day(data.entry.date) : null,
          disbursedAmount: data.entry?.amount ?? null,
          paymentMethodId: data.entry?.methodId ?? null,
          createdById,
          isDeleted: data.isDeleted ?? false,
        },
      });
    const pay = (
      loanId: string,
      date: string,
      amount: number,
      interest: number,
      methodId: string,
      extra: { isDeleted?: boolean } = {},
    ) =>
      db.loanPayment.create({
        data: { organizationId, loanId, paymentDate: day(date), amount, interest, paymentMethodId: methodId, createdById, ...extra },
      });

    const bank = await loan({
      lender: 'Banco',
      principal: 10_000_000,
      loanDate: '2026-11-05',
      entry: { amount: 9_800_000, date: '2026-11-05', methodId: cash },
    });
    await pay(bank.id, '2026-11-10', 1_000_000, 200_000, card);
    await pay(bank.id, '2026-11-12', 500_000, 0, card, { isDeleted: true });
    await pay(bank.id, '2026-11-20', 700_000, 100_000, card);
    await loan({
      lender: 'Escalonado',
      principal: 2_000_000,
      loanDate: '2026-12-01',
      entry: { amount: 1_900_000, date: '2026-12-05', methodId: card },
    });
    await loan({ lender: 'Familiar', principal: 3_000_000, loanDate: '2026-11-06' });
    const hidden = await loan({
      lender: 'Borrado',
      principal: 5_000_000,
      loanDate: '2026-11-07',
      entry: { amount: 4_000_000, date: '2026-11-07', methodId: cash },
      isDeleted: true,
    });
    await pay(hidden.id, '2026-11-08', 90_000, 90_000, cash);

    const foreign = await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Efectivo', type: 'CASH' } });
    await db.loan.create({
      data: {
        organizationId: beta.organization.id,
        lender: 'Ajeno',
        principal: 777_000,
        loanDate: day('2026-11-05'),
        disbursedOn: day('2026-11-05'),
        disbursedAmount: 777_000,
        paymentMethodId: foreign.id,
        createdById: beta.owner.id,
      },
    });
  });

  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('entradas y salidas de dinero', () => {
    it('suma la plata entregada como entrada y cada pago completo como salida, cada uno en su línea', async () => {
      const res = await get('cash-flow', NOV);

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({
        cashInflows: 9_900_000,
        loanInflows: 9_800_000,
        expenseOutflows: 10_000,
        supplierPaymentOutflows: 0,
        loanPaymentOutflows: 1_000_000,
        cashOutflows: 1_010_000,
        netCashFlow: 8_890_000,
        cashByMethod: [
          { method: 'Efectivo', amount: 9_900_000 },
        ],
        outflowsByMethod: [
          { method: 'Tarjeta', amount: 1_000_000 },
          { method: 'Efectivo', amount: 10_000 },
        ],
      });
      expect(res.body.data).toEqual([
        {
          period: '2026-11-02',
          inflows: 9_900_000,
          outflows: 10_000,
          expenseOutflows: 10_000,
          supplierPaymentOutflows: 0,
          loanInflows: 9_800_000,
          loanPaymentOutflows: 0,
          net: 9_890_000,
        },
        {
          period: '2026-11-09',
          inflows: 0,
          outflows: 1_000_000,
          expenseOutflows: 0,
          supplierPaymentOutflows: 0,
          loanInflows: 0,
          loanPaymentOutflows: 1_000_000,
          net: -1_000_000,
        },
      ]);
    });

    it('un préstamo sin entrada, uno borrado, un pago borrado o fuera del rango no suman', async () => {
      const res = await get('cash-flow', { from: '2026-11-06', to: '2026-11-09' });

      expect(res.body.summary).toMatchObject({ loanInflows: 0, loanPaymentOutflows: 0, cashInflows: 0, cashOutflows: 0 });
      expect(res.body.data).toEqual([]);
    });

    it('con la tienda no entran los préstamos', async () => {
      const res = await get('cash-flow', { ...NOV, storeId });

      expect(res.body.summary).toMatchObject({ cashInflows: 100_000, loanInflows: 0, loanPaymentOutflows: 0 });
    });
  });

  describe('pérdidas y ganancias', () => {
    it('resta los intereses y lo descontado al desembolsar, y recibir o devolver capital no mueve la ganancia', async () => {
      const res = await get('profit-loss', NOV);

      expect(res.status).toBe(200);
      expect(res.body.summary).toMatchObject({
        totalRevenue: 100_000,
        costOfGoodsSold: 60_000,
        grossProfit: 40_000,
        operatingExpenses: 10_000,
        loanInterest: 400_000,
        writtenOff: 0,
        recovered: 0,
        lostBalances: 0,
        netProfit: -370_000,
        netMargin: -370,
      });
      expect(res.body.data).toEqual([
        { period: '2026-11-02', revenue: 100_000, cogs: 60_000, grossProfit: 40_000, operatingExpenses: 10_000, loanInterest: 200_000, lostBalances: 0, netProfit: -170_000 },
        { period: '2026-11-09', revenue: 0, cogs: 0, grossProfit: 0, operatingExpenses: 0, loanInterest: 200_000, lostBalances: 0, netProfit: -200_000 },
      ]);
    });

    it('el interés cuenta en la fecha de su pago y lo descontado, en la fecha del préstamo', async () => {
      const descuento = await get('profit-loss', { from: '2026-11-05', to: '2026-11-05' });
      const pago = await get('profit-loss', { from: '2026-11-10', to: '2026-11-10' });

      expect(descuento.body.summary).toMatchObject({ loanInterest: 200_000, lostBalances: 0, netProfit: -200_000 });
      expect(pago.body.summary).toMatchObject({ loanInterest: 200_000, lostBalances: 0, netProfit: -200_000 });
    });

    it('con la tienda no entran los préstamos', async () => {
      const res = await get('profit-loss', { ...NOV, storeId });

      expect(res.body.summary).toMatchObject({ loanInterest: 0, operatingExpenses: 0, netProfit: 40_000 });
    });
  });

  describe('Excel', () => {
    const sheetOf = async (report: 'cash-flow' | 'profit-loss') => {
      const res = await request(app)
        .get(`${REPORTS}/${report}/export`)
        .query(NOV)
        .set({ cookie: owner })
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
      const rows: unknown[][] = [];
      workbook.worksheets[0]!.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
      return rows;
    };

    it('Entradas y salidas trae los préstamos recibidos y los pagos de préstamos en su columna', async () => {
      const rows = await sheetOf('cash-flow');
      const header = rows.find((row) => row[0] === 'Período')!;
      const total = rows.find((row) => row[0] === 'Total')!;

      expect(header).toEqual(['Período', 'Entradas', 'Préstamos recibidos', 'Gastos', 'Pagos a proveedores', 'Pagos de préstamos', 'Salidas', 'Neto']);
      expect(total).toEqual(['Total', 9_900_000, 9_800_000, 10_000, 0, 1_000_000, 1_010_000, 8_890_000]);
    });

    it('Pérdidas y ganancias trae los intereses y otros cobros antes de la ganancia neta', async () => {
      const rows = await sheetOf('profit-loss');
      const header = rows.find((row) => row[0] === 'Período')!;
      const total = rows.find((row) => row[0] === 'Total')!;

      expect(header.slice(-4)).toEqual(['Gastos de operación', 'Intereses y otros cobros', 'Saldos perdidos', 'Ganancia Neta']);
      expect(total.slice(-4)).toEqual([10_000, 400_000, 0, -370_000]);
    });
  });

  describe('fechas distintas entre el préstamo y su entrada', () => {
    it('la entrada cuenta en la fecha de la entrada y no en la del préstamo', async () => {
      const loanDay = await get('cash-flow', { from: '2026-12-01', to: '2026-12-03' });
      const entryDay = await get('cash-flow', { from: '2026-12-04', to: '2026-12-06' });

      expect(loanDay.body.summary).toMatchObject({ loanInflows: 0, cashInflows: 0 });
      expect(entryDay.body.summary).toMatchObject({
        loanInflows: 1_900_000,
        cashInflows: 1_900_000,
        cashByMethod: [{ method: 'Tarjeta', amount: 1_900_000 }],
      });
    });

    it('lo descontado cuenta en la fecha del préstamo y no en la de la entrada', async () => {
      const loanDay = await get('profit-loss', { from: '2026-12-01', to: '2026-12-03' });
      const entryDay = await get('profit-loss', { from: '2026-12-04', to: '2026-12-06' });

      expect(loanDay.body.summary).toMatchObject({ loanInterest: 100_000, lostBalances: 0, netProfit: -100_000 });
      expect(entryDay.body.summary).toMatchObject({ loanInterest: 0, lostBalances: 0, netProfit: 0 });
    });
  });

  describe('permisos y aislamiento', () => {
    it.each(['cash-flow', 'profit-loss'] as const)('%s: el administrador recibe 403', async (report) => {
      expect((await get(report, NOV, admin)).status).toBe(403);
    });

    it('otra organización solo ve sus préstamos', async () => {
      const cashFlow = await get('cash-flow', NOV, betaOwner);
      const profitLoss = await get('profit-loss', NOV, betaOwner);

      expect(cashFlow.body.summary).toMatchObject({ loanInflows: 777_000, loanPaymentOutflows: 0, cashInflows: 777_000 });
      expect(profitLoss.body.summary).toMatchObject({ loanInterest: 0 });
    });
  });
});
