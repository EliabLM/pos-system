import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

const REPORTS = '/api/v1/reports/financial';
type Report = 'cash-flow' | 'profit-loss' | 'profitability';
const REPORTS_LIST: Report[] = ['cash-flow', 'profit-loss', 'profitability'];

describe('reportes financieros por HTTP (#360)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  const ids = {} as Record<'north' | 'beer' | 'bread' | 'rum' | 'drinks' | 'liquor' | 'rent' | 'utilities', string>;

  const get = async (report: Report, query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${report}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${REPORTS}/${report}`);
    return res;
  };
  const NOV_1_15 = { from: '2026-11-01', to: '2026-11-15' };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-financieros');
    beta = await fixtures.createTenant('beta-financieros');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const organizationId = alpha.organization.id;
    ids.north = (await db.store.create({ data: { organizationId, name: 'Tienda norte', address: 'Calle 2' } })).id;
    const seller = await db.seller.create({ data: { organizationId, name: 'Ana' } });
    const method = async (name: string, type: 'CASH' | 'CARD' | 'CREDIT') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    const cash = await method('Efectivo', 'CASH');
    const card = await method('Tarjeta', 'CARD');
    const credit = await method('Crédito', 'CREDIT');
    ids.drinks = (await db.category.create({ data: { organizationId, name: 'Bebidas' } })).id;
    ids.liquor = (await db.category.create({ data: { organizationId, name: 'Licores' } })).id;
    const product = async (name: string, costPrice: number, salePrice: number, categoryId: string | null) =>
      (await db.product.create({ data: { organizationId, name, categoryId, costPrice, salePrice, currentStock: 100 } })).id;
    ids.beer = await product('Cerveza', 400, 1_000, ids.drinks);
    ids.bread = await product('Pan', 100, 500, null);
    ids.rum = await product('Ron', 4_000, 5_000, ids.liquor);

    const shiftIn = async (tenant: Tenant, storeId: string, openedById = tenant.admin.id) => {
      const register = await db.cashRegister.create({
        data: { organizationId: tenant.organization.id, storeId, name: `Caja ${storeId.slice(0, 4)}` },
      });
      return (
        await db.cashShift.create({
          data: { organizationId: tenant.organization.id, cashRegisterId: register.id, openedById, base: 0 },
        })
      ).id;
    };
    const centro = { storeId: alpha.store.id, shiftId: await shiftIn(alpha, alpha.store.id) };
    const norte = { storeId: ids.north, shiftId: await shiftIn(alpha, ids.north, alpha.owner.id) };

    let n = 0;
    const sell = async (
      at: string,
      where: { storeId: string; shiftId: string },
      lines: Array<[productId: string, quantity: number, price: number]>,
      payments: Array<[methodId: string, amount: number, paidAt?: string]>,
      status: 'PAID' | 'PENDING' | 'CANCELLED' = 'PAID',
    ) => {
      const total = lines.reduce((sum, [, quantity, price]) => sum + quantity * price, 0);
      const costs = await db.product.findMany({
        where: { id: { in: lines.map(([productId]) => productId) } },
        select: { id: true, costPrice: true },
      });
      const costOf = (productId: string) => costs.find((product) => product.id === productId)?.costPrice ?? 0;
      await db.sale.create({
        data: {
          organizationId,
          ...where,
          userId: alpha.admin.id,
          sellerId: seller.id,
          saleNumber: `F-${++n}`,
          subtotal: total,
          total,
          status,
          saleDate: new Date(at),
          saleItems: {
            create: lines.map(([productId, quantity, unitPrice]) => ({
              productId,
              quantity,
              unitPrice,
              unitCost: costOf(productId),
              subtotal: quantity * unitPrice,
            })),
          },
          salePayments: {
            create: payments.map(([paymentMethodId, amount, paidAt]) => ({
              paymentMethodId,
              shiftId: where.shiftId,
              amount,
              paymentDate: new Date(paidAt ?? at),
            })),
          },
        },
      });
    };
    await sell('2026-11-01T23:30:00-05:00', centro, [[ids.beer, 1, 1_000]], [[cash, 1_000]]);
    await sell('2026-11-02T00:05:00-05:00', centro, [[ids.beer, 2, 1_000], [ids.bread, 1, 500]], [[cash, 2_500]]);
    await sell('2026-11-02T20:00:00-05:00', norte, [[ids.rum, 1, 5_000]], [[card, 5_000]]);
    await sell('2026-11-02T13:00:00-05:00', centro, [[ids.beer, 5, 1_000]], [[cash, 5_000]], 'CANCELLED');
    await sell(
      '2026-11-10T10:00:00-05:00',
      centro,
      [[ids.bread, 4, 500]],
      [[credit, 2_000], [cash, 500, '2026-11-12T09:00:00-05:00']],
      'PENDING',
    );

    for (const [productId, costPrice] of [[ids.beer, 900], [ids.bread, 350], [ids.rum, 6_100]] as const) {
      await db.product.update({ where: { id: productId }, data: { costPrice } });
    }

    const { shiftId } = centro;
    const cancelled = await db.sale.findFirstOrThrow({ where: { organizationId, status: 'CANCELLED' } });
    await db.cashMovement.createMany({
      data: [
        { organizationId, shiftId, type: 'WITHDRAWAL', amount: 700, reason: 'A la caja fuerte', createdById: alpha.admin.id },
        { organizationId, shiftId, type: 'REFUND', amount: 400, reason: 'Devolución', createdById: alpha.admin.id, saleId: cancelled.id },
      ],
    });
    const supplier = await db.supplier.create({ data: { organizationId, name: 'Proveedor' } });
    const purchase = await db.purchase.create({
      data: {
        organizationId,
        supplierId: supplier.id,
        purchaseNumber: 'C-1',
        total: 8_000,
        status: 'RECEIVED',
        purchaseDate: new Date('2026-11-02T10:00:00-05:00'),
        receivedDate: new Date('2026-11-02T10:00:00-05:00'),
      },
    });

    ids.rent = (await db.expenseCategory.create({ data: { organizationId, name: 'Arriendo del local' } })).id;
    ids.utilities = (await db.expenseCategory.create({ data: { organizationId, name: 'Luz y agua', isActive: false } })).id;
    const spend = async (
      day: string,
      categoryId: string,
      amount: number,
      storeId: string | null,
      extra: { isDeleted?: boolean; organizationId?: string; paymentMethodId?: string; createdById?: string } = {},
    ) =>
      db.expense.create({
        data: {
          organizationId,
          expenseDate: new Date(`${day}T00:00:00.000Z`),
          categoryId,
          amount,
          paymentMethodId: cash,
          storeId,
          createdById: alpha.owner.id,
          ...extra,
        },
      });
    await spend('2026-11-02', ids.rent, 1_500, null);
    await spend('2026-11-10', ids.utilities, 300, ids.north, { paymentMethodId: card });
    await spend('2026-11-14', ids.rent, 500, alpha.store.id);
    await spend('2026-11-03', ids.rent, 9_000, null, { isDeleted: true });
    await spend('2026-11-16', ids.rent, 7_000, null);
    await spend('2026-10-20', ids.utilities, 2_000, null);

    const pay = (
      day: string,
      amount: number,
      paymentMethodId: string,
      extra: { isDeleted?: boolean; organizationId?: string; supplierId?: string; purchaseId?: string; createdById?: string } = {},
    ) =>
      db.supplierPayment.create({
        data: {
          organizationId,
          supplierId: supplier.id,
          purchaseId: purchase.id,
          paymentDate: new Date(`${day}T00:00:00.000Z`),
          amount,
          paymentMethodId,
          createdById: alpha.owner.id,
          ...extra,
        },
      });
    await pay('2026-11-03', 1_200, cash);
    await pay('2026-11-10', 800, card);
    await pay('2026-11-04', 3_000, cash, { isDeleted: true });
    await pay('2026-11-16', 5_000, cash);
    await pay('2026-10-20', 600, card);

    const betaId = beta.organization.id;
    const betaShift = await shiftIn(beta, beta.store.id);
    const betaSeller = await db.seller.create({ data: { organizationId: betaId, name: 'Beta' } });
    const betaCash = await db.paymentMethod.create({ data: { organizationId: betaId, name: 'Efectivo', type: 'CASH' } });
    const betaProduct = await db.product.create({
      data: { organizationId: betaId, name: 'Ajeno', costPrice: 1, salePrice: 9_999, currentStock: 10 },
    });
    await db.sale.create({
      data: {
        organizationId: betaId,
        storeId: beta.store.id,
        shiftId: betaShift,
        userId: beta.admin.id,
        sellerId: betaSeller.id,
        saleNumber: 'B-1',
        subtotal: 9_999,
        total: 9_999,
        saleDate: new Date('2026-11-02T12:00:00-05:00'),
        saleItems: { create: [{ productId: betaProduct.id, quantity: 1, unitPrice: 9_999, unitCost: 1, subtotal: 9_999 }] },
        salePayments: {
          create: [{ paymentMethodId: betaCash.id, shiftId: betaShift, amount: 9_999, paymentDate: new Date('2026-11-02T12:00:00-05:00') }],
        },
      },
    });
    const betaSupplier = await db.supplier.create({ data: { organizationId: betaId, name: 'Proveedor beta' } });
    const betaPurchase = await db.purchase.create({
      data: { organizationId: betaId, supplierId: betaSupplier.id, purchaseNumber: 'CB-1', total: 9_000, status: 'RECEIVED' },
    });
    await pay('2026-11-02', 7_000, betaCash.id, {
      organizationId: betaId,
      supplierId: betaSupplier.id,
      purchaseId: betaPurchase.id,
      createdById: beta.owner.id,
    });
    const betaRent = await db.expenseCategory.create({ data: { organizationId: betaId, name: 'Arriendo beta' } });
    await spend('2026-11-02', betaRent.id, 50_000, null, {
      organizationId: betaId,
      paymentMethodId: betaCash.id,
      createdById: beta.owner.id,
    });
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('entradas y salidas de dinero', () => {
    it('resta a lo cobrado los gastos y los pagos a proveedores por su fecha, sin la compra, el retiro, la devolución ni lo borrado', async () => {
      const res = await get('cash-flow', NOV_1_15);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        summary: {
          cashInflows: 9_000,
          loanInflows: 0,
          expenseOutflows: 2_300,
          supplierPaymentOutflows: 2_000,
          loanPaymentOutflows: 0,
          cashOutflows: 4_300,
          netCashFlow: 4_700,
          cashByMethod: [
            { method: 'Tarjeta', amount: 5_000 },
            { method: 'Efectivo', amount: 4_000 },
          ],
          outflowsByMethod: [
            { method: 'Efectivo', amount: 3_200 },
            { method: 'Tarjeta', amount: 1_100 },
          ],
        },
        data: [
          { period: '2026-10-26', inflows: 1_000, outflows: 0, expenseOutflows: 0, supplierPaymentOutflows: 0, loanInflows: 0, loanPaymentOutflows: 0, net: 1_000 },
          { period: '2026-11-02', inflows: 7_500, outflows: 2_700, expenseOutflows: 1_500, supplierPaymentOutflows: 1_200, loanInflows: 0, loanPaymentOutflows: 0, net: 4_800 },
          { period: '2026-11-09', inflows: 500, outflows: 1_600, expenseOutflows: 800, supplierPaymentOutflows: 800, loanInflows: 0, loanPaymentOutflows: 0, net: -1_100 },
        ],
      });
    });

    it('hasta 8 días da una fila por día: el pago del 3 sin cobros da su fila negativa', async () => {
      const res = await get('cash-flow', { from: '2026-11-01', to: '2026-11-08' });

      expect(res.body.data).toEqual([
        { period: '2026-11-01', inflows: 1_000, outflows: 0, expenseOutflows: 0, supplierPaymentOutflows: 0, loanInflows: 0, loanPaymentOutflows: 0, net: 1_000 },
        { period: '2026-11-02', inflows: 7_500, outflows: 1_500, expenseOutflows: 1_500, supplierPaymentOutflows: 0, loanInflows: 0, loanPaymentOutflows: 0, net: 6_000 },
        { period: '2026-11-03', inflows: 0, outflows: 1_200, expenseOutflows: 0, supplierPaymentOutflows: 1_200, loanInflows: 0, loanPaymentOutflows: 0, net: -1_200 },
      ]);
    });

    it('el pago cuenta el día de Colombia de su fecha, sin hora: el último día del rango entra y el siguiente no', async () => {
      const last = await get('cash-flow', { from: '2026-11-03', to: '2026-11-03' });
      const before = await get('cash-flow', { from: '2026-11-01', to: '2026-11-02' });

      expect(last.body.summary).toMatchObject({ supplierPaymentOutflows: 1_200, cashOutflows: 1_200 });
      expect(before.body.summary).toMatchObject({ supplierPaymentOutflows: 0, cashOutflows: 1_500 });
    });

    it('un periodo solo con salidas da su fila con neto negativo', async () => {
      const res = await get('cash-flow', { from: '2026-11-09', to: '2026-11-15' });

      expect(res.body.data).toEqual([
        { period: '2026-11-10', inflows: 0, outflows: 1_100, expenseOutflows: 300, supplierPaymentOutflows: 800, loanInflows: 0, loanPaymentOutflows: 0, net: -1_100 },
        { period: '2026-11-12', inflows: 500, outflows: 0, expenseOutflows: 0, supplierPaymentOutflows: 0, loanInflows: 0, loanPaymentOutflows: 0, net: 500 },
        { period: '2026-11-14', inflows: 0, outflows: 500, expenseOutflows: 500, supplierPaymentOutflows: 0, loanInflows: 0, loanPaymentOutflows: 0, net: -500 },
      ]);
    });

    it('sin cobros ni salidas da ceros, sin filas', async () => {
      const res = await get('cash-flow', { from: '2026-12-01', to: '2026-12-15' });

      expect(res.body).toEqual({
        summary: {
          cashInflows: 0,
          loanInflows: 0,
          expenseOutflows: 0,
          supplierPaymentOutflows: 0,
          loanPaymentOutflows: 0,
          cashOutflows: 0,
          netCashFlow: 0,
          cashByMethod: [],
          outflowsByMethod: [],
        },
        data: [],
      });
    });

    it('con la tienda solo cuenta sus cobros y sus gastos, sin pagos a proveedores', async () => {
      const res = await get('cash-flow', { ...NOV_1_15, storeId: ids.north });

      expect(res.body.summary).toEqual({
        cashInflows: 5_000,
        loanInflows: 0,
        expenseOutflows: 300,
        supplierPaymentOutflows: 0,
        loanPaymentOutflows: 0,
        cashOutflows: 300,
        netCashFlow: 4_700,
        cashByMethod: [{ method: 'Tarjeta', amount: 5_000 }],
        outflowsByMethod: [{ method: 'Tarjeta', amount: 300 }],
      });
    });

    it('con la tienda centro no cuenta los gastos de todo el negocio, los de otra tienda ni los pagos a proveedores', async () => {
      const res = await get('cash-flow', { ...NOV_1_15, storeId: alpha.store.id });

      expect(res.body.summary).toMatchObject({
        expenseOutflows: 500,
        supplierPaymentOutflows: 0,
        cashOutflows: 500,
        outflowsByMethod: [{ method: 'Efectivo', amount: 500 }],
      });
    });
  });

  describe('pérdidas y ganancias', () => {
    it('resta a lo vendido el costo guardado en cada venta y los gastos del rango, sin la compra, los pagos a proveedores ni el gasto borrado', async () => {
      const res = await get('profit-loss', NOV_1_15);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        summary: {
          totalRevenue: 10_500,
          costOfGoodsSold: 5_700,
          grossProfit: 4_800,
          grossMargin: 45.71,
          operatingExpenses: 2_300,
          expensesByCategory: [
            { categoryId: ids.rent, categoryName: 'Arriendo del local', amount: 2_000 },
            { categoryId: ids.utilities, categoryName: 'Luz y agua', amount: 300 },
          ],
          loanInterest: 0,
          writtenOff: 0,
          recovered: 0,
          lostBalances: 0,
          netProfit: 2_500,
          netMargin: 23.81,
        },
        data: [
          { period: '2026-10-26', revenue: 1_000, cogs: 400, grossProfit: 600, operatingExpenses: 0, loanInterest: 0, lostBalances: 0, netProfit: 600 },
          { period: '2026-11-02', revenue: 7_500, cogs: 4_900, grossProfit: 2_600, operatingExpenses: 1_500, loanInterest: 0, lostBalances: 0, netProfit: 1_100 },
          { period: '2026-11-09', revenue: 2_000, cogs: 400, grossProfit: 1_600, operatingExpenses: 800, loanInterest: 0, lostBalances: 0, netProfit: 800 },
        ],
      });
    });

    it('editar el costo de un producto no cambia la ganancia de un periodo con ventas hechas', async () => {
      const before = await get('profit-loss', NOV_1_15);
      const profitabilityBefore = await get('profitability', NOV_1_15);

      const edit = await request(app)
        .patch(`/api/v1/products/${ids.beer}`)
        .set({ cookie: owner })
        .send({ costPrice: 50_000 });
      const after = await get('profit-loss', NOV_1_15);
      const profitabilityAfter = await get('profitability', NOV_1_15);
      await db.product.update({ where: { id: ids.beer }, data: { costPrice: 900 } });

      expect(edit.status).toBe(200);
      expect(after.body).toEqual(before.body);
      expect(after.body.summary).toMatchObject({ costOfGoodsSold: 5_700, grossProfit: 4_800 });
      expect(profitabilityAfter.body).toEqual(profitabilityBefore.body);
    });

    it('el 1 no incluye la venta de las 00:05 del 2', async () => {
      const res = await get('profit-loss', { from: '2026-11-01', to: '2026-11-01' });

      expect(res.body.summary).toMatchObject({ totalRevenue: 1_000, costOfGoodsSold: 400 });
    });

    it.each([
      ['2026-11-08', ['2026-11-01', '2026-11-02']],
      ['2026-11-09', ['2026-10-26', '2026-11-02']],
      ['2026-12-31', ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16']],
      ['2027-01-01', ['2026-11-01']],
    ])('del 1 de noviembre al %s agrupa según el largo del rango', async (to, periods) => {
      const res = await get('profit-loss', { from: '2026-11-01', to });

      expect(res.body.data.map((row: { period: string }) => row.period)).toEqual(periods);
    });

    it('sin ventas ni gastos da ceros, sin filas', async () => {
      const res = await get('profit-loss', { from: '2026-10-01', to: '2026-10-02' });

      expect(res.body).toEqual({
        summary: {
          totalRevenue: 0,
          costOfGoodsSold: 0,
          grossProfit: 0,
          grossMargin: 0,
          operatingExpenses: 0,
          expensesByCategory: [],
          loanInterest: 0,
          writtenOff: 0,
          recovered: 0,
          lostBalances: 0,
          netProfit: 0,
          netMargin: 0,
        },
        data: [],
      });
    });

    it('un periodo solo con gastos da su fila y una ganancia neta negativa', async () => {
      const res = await get('profit-loss', { from: '2026-11-16', to: '2026-11-20' });

      expect(res.body).toEqual({
        summary: {
          totalRevenue: 0,
          costOfGoodsSold: 0,
          grossProfit: 0,
          grossMargin: 0,
          operatingExpenses: 7_000,
          expensesByCategory: [{ categoryId: ids.rent, categoryName: 'Arriendo del local', amount: 7_000 }],
          loanInterest: 0,
          writtenOff: 0,
          recovered: 0,
          lostBalances: 0,
          netProfit: -7_000,
          netMargin: 0,
        },
        data: [{ period: '2026-11-16', revenue: 0, cogs: 0, grossProfit: 0, operatingExpenses: 7_000, loanInterest: 0, lostBalances: 0, netProfit: -7_000 }],
      });
    });

    it('el periodo anterior cuenta sus propios gastos', async () => {
      const res = await get('profit-loss', { from: '2026-10-17', to: '2026-10-31' });

      expect(res.body.summary).toMatchObject({
        totalRevenue: 0,
        operatingExpenses: 2_000,
        expensesByCategory: [{ categoryId: ids.utilities, categoryName: 'Luz y agua', amount: 2_000 }],
        netProfit: -2_000,
      });
    });

    it('con la tienda solo cuenta sus ventas y sus gastos, sin los generales', async () => {
      const res = await get('profit-loss', { ...NOV_1_15, storeId: ids.north });

      expect(res.body.summary).toEqual({
        totalRevenue: 5_000,
        costOfGoodsSold: 4_000,
        grossProfit: 1_000,
        grossMargin: 20,
        operatingExpenses: 300,
        expensesByCategory: [{ categoryId: ids.utilities, categoryName: 'Luz y agua', amount: 300 }],
        loanInterest: 0,
        writtenOff: 0,
        recovered: 0,
        lostBalances: 0,
        netProfit: 700,
        netMargin: 14,
      });
    });
  });

  describe('rentabilidad', () => {
    it('da los productos por margen y las categorías por lo vendido', async () => {
      const res = await get('profitability', NOV_1_15);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        byProduct: [
          { productId: ids.bread, productName: 'Pan', revenue: 2_500, cost: 500, profit: 2_000, margin: 80, units: 5 },
          { productId: ids.beer, productName: 'Cerveza', revenue: 3_000, cost: 1_200, profit: 1_800, margin: 60, units: 3 },
          { productId: ids.rum, productName: 'Ron', revenue: 5_000, cost: 4_000, profit: 1_000, margin: 20, units: 1 },
        ],
        byCategory: [
          { categoryId: ids.liquor, categoryName: 'Licores', revenue: 5_000, cost: 4_000, profit: 1_000, margin: 20 },
          { categoryId: ids.drinks, categoryName: 'Bebidas', revenue: 3_000, cost: 1_200, profit: 1_800, margin: 60 },
          { categoryId: null, categoryName: 'Sin Categoría', revenue: 2_500, cost: 500, profit: 2_000, margin: 80 },
        ],
        summary: { averageMargin: 53.33, topMarginProduct: 'Pan', topRevenueProduct: 'Ron' },
      });
    });

    it('con la tienda norte solo el ron', async () => {
      const res = await get('profitability', { ...NOV_1_15, storeId: ids.north });

      expect(res.body.byProduct.map((row: { productName: string }) => row.productName)).toEqual(['Ron']);
      expect(res.body.summary).toEqual({ averageMargin: 20, topMarginProduct: 'Ron', topRevenueProduct: 'Ron' });
    });

    it('sin ventas no hay producto destacado', async () => {
      const res = await get('profitability', { from: '2026-10-01', to: '2026-10-02' });

      expect(res.body).toEqual({
        byProduct: [],
        byCategory: [],
        summary: { averageMargin: 0, topMarginProduct: null, topRevenueProduct: null },
      });
    });
  });

  it('@pos/api-client lee el flujo de caja con sus filtros', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });

    const report = await unwrap(
      api.GET('/api/v1/reports/financial/cash-flow', { params: { query: { ...NOV_1_15, storeId: ids.north } } }),
    ).finally(server.close);

    expect(report.summary.cashInflows).toBe(5_000);
  });

  describe('permisos, aislamiento y filtros', () => {
    it.each(REPORTS_LIST)('%s: el administrador recibe 403', async (report) => {
      expect((await get(report, NOV_1_15, admin)).status).toBe(403);
    });

    it.each(REPORTS_LIST)('%s: sin sesión, 401', async (report) => {
      expect((await request(app).get(`${REPORTS}/${report}`).query(NOV_1_15)).status).toBe(401);
    });

    it('el propietario de otra organización no ve nada de alfa, ni filtrando por su tienda', async () => {
      const own = await get('profit-loss', NOV_1_15, betaOwner);
      const query = { ...NOV_1_15, storeId: alpha.store.id };
      const cashFlow = await get('cash-flow', query, betaOwner);
      const profitLoss = await get('profit-loss', query, betaOwner);
      const profitability = await get('profitability', query, betaOwner);

      const ownCashFlow = await get('cash-flow', NOV_1_15, betaOwner);

      expect(own.body.summary).toMatchObject({ totalRevenue: 9_999, operatingExpenses: 50_000 });
      expect(ownCashFlow.body.summary).toMatchObject({
        cashInflows: 9_999,
        expenseOutflows: 50_000,
        supplierPaymentOutflows: 7_000,
        cashOutflows: 57_000,
        netCashFlow: -47_001,
        outflowsByMethod: [{ method: 'Efectivo', amount: 57_000 }],
      });
      expect(cashFlow.body.summary).toMatchObject({
        cashInflows: 0,
        cashOutflows: 0,
        supplierPaymentOutflows: 0,
        cashByMethod: [],
        outflowsByMethod: [],
      });
      expect(profitLoss.body).toMatchObject({
        summary: { totalRevenue: 0, costOfGoodsSold: 0, operatingExpenses: 0, expensesByCategory: [] },
        data: [],
      });
      expect(profitability.body).toMatchObject({ byProduct: [], byCategory: [] });
    });

    it.each(REPORTS_LIST)('%s: `to` 366 días después de `from` responde 200 y 367 responde 422', async (report) => {
      expect((await get(report, { from: '2025-01-01', to: '2026-01-02' })).status).toBe(200);
      expect((await get(report, { from: '2025-01-01', to: '2026-01-03' })).status).toBe(422);
    });

    it.each(REPORTS_LIST)('%s: sin rango, invertido o de más de 366 días responde 422', async (report) => {
      for (const query of [{}, { from: '2026-11-02', to: '2026-11-01' }, { from: '2025-01-01', to: '2026-01-03' }] as Record<string, string>[]) {
        const res = await get(report, query);

        expect(res.status).toBe(422);
        expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      }
    });
  });

});
