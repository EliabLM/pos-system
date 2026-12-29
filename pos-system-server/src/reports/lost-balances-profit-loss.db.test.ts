import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { HEADER_ROW } from './report-workbook.js';

const SALES = '/api/v1/sales';
const CANCEL = '/api/v1/sales/{id}/cancel';
const SALE_WRITE_OFF = '/api/v1/sales/{id}/write-off';
const SALE_PAYMENTS = '/api/v1/sales/{id}/payments';
const SALE_PAYMENT = '/api/v1/sales/{id}/payments/{paymentId}';
const RECEIVABLE = '/api/v1/accounts-receivable';
const OPENING_BALANCES = `${RECEIVABLE}/opening-balances`;
const OPENING_WRITE_OFF = `${RECEIVABLE}/opening-balances/{id}/write-off`;
const OPENING_PAYMENTS = `${RECEIVABLE}/opening-balances/{id}/payments`;
const PROFIT_LOSS = '/api/v1/reports/financial/profit-loss';
const CASH_FLOW = '/api/v1/reports/financial/cash-flow';
const REASON = 'Se fue de la ciudad y no contesta el teléfono.';

const OCTOBER = new Date('2026-10-10T10:00:00-05:00');
const MARKED = new Date('2026-12-15T09:30:00-05:00');
const SAME_DAY = new Date('2026-12-15T17:45:00-05:00');
const MARKED_LATE = new Date('2026-12-16T04:30:00.000Z');
const JANUARY = new Date('2027-01-20T11:00:00-05:00');
const FEBRUARY = new Date('2027-02-03T16:00:00-05:00');
const FEBRUARY_LATER = new Date('2027-02-03T17:00:00-05:00');
const FEBRUARY_LATE = new Date('2027-02-04T04:30:00.000Z');
const FEBRUARY_LAST = new Date('2027-02-03T18:00:00-05:00');

const MONTHS = {
  october: { from: '2026-10-01', to: '2026-10-31' },
  november: { from: '2026-11-01', to: '2026-11-30' },
  december: { from: '2026-12-01', to: '2026-12-31' },
  january: { from: '2027-01-01', to: '2027-01-31' },
  february: { from: '2027-02-01', to: '2027-02-28' },
  all: { from: '2026-10-01', to: '2027-02-28' },
};

interface Counter {
  member: Member;
  productId: string;
  sellerId: string;
  cashId: string;
}

interface Payment {
  id: string;
  amount: number;
  recovered: boolean;
}

describe('Saldos perdidos en Pérdidas y ganancias (#914)', { timeout: 180_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const at = (date: Date) => vi.setSystemTime(date);

  const as = async (member: Member) => {
    const slot = `${member.email}@${Date.now()}`;
    const cached = cookies.get(slot);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(slot, cookie);
    return cookie;
  };

  const send = async (
    method: HttpMethod,
    path: string,
    member: Member,
    {
      id = '',
      paymentId = '',
      body,
      key = null,
      query,
    }: { id?: string; paymentId?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id).replace('{paymentId}', paymentId)).set('cookie', await as(member));
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const counter = async (tenant: Tenant, storeId: string, label: string, member = tenant.owner): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await send('post', '/api/v1/shifts', member, { key: randomUUID(), body: { cashRegisterId: caja.id, base: 100_000 } });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Taladro ${label}`, costPrice: 65_000, salePrice: 100_000, currentStock: 50 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Carlos ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return { member, productId: product.id, sellerId: seller.id, cashId: cash.id };
  };

  const business = async (label: string) => {
    at(OCTOBER);
    const tenant = await fixtures.createTenant(label);
    const main = await counter(tenant, tenant.store.id, `${label}-centro`);
    return { tenant, main };
  };

  const sellToLuis = async (tenant: Tenant, by: Counter) => {
    at(OCTOBER);
    const luis = await db.customer.create({ data: { organizationId: tenant.organization.id, firstName: 'Luis', lastName: 'Herrera' } });
    const sold = await send('post', SALES, by.member, {
      key: randomUUID(),
      body: {
        sellerId: by.sellerId,
        customerId: luis.id,
        status: 'CREDIT',
        dueDate: '2026-11-10',
        saleDate: OCTOBER.toISOString(),
        items: [{ productId: by.productId, quantity: 2 }],
        payments: [{ paymentMethodId: by.cashId, amount: 120_000 }],
      },
    });
    if (sold.status !== 201) throw new Error(`sell ${sold.status}: ${sold.text}`);
    return sold.body.id as string;
  };

  const markLost = async (tenant: Tenant, saleId: string, when = MARKED) => {
    at(when);
    const res = await send('post', SALE_WRITE_OFF, tenant.owner, { id: saleId, key: randomUUID(), body: { reason: REASON } });
    expect(res.status).toBe(201);
  };

  const undo = async (tenant: Tenant, saleId: string, when: Date) => {
    at(when);
    const res = await send('delete', SALE_WRITE_OFF, tenant.owner, { id: saleId });
    expect(res.status).toBe(200);
  };

  const pay = async (by: Counter, saleId: string, amount: number, when = FEBRUARY) => {
    at(when);
    const res = await send('post', SALE_PAYMENTS, by.member, { id: saleId, key: randomUUID(), body: { paymentMethodId: by.cashId, amount } });
    expect(res.status).toBe(201);
    return res.body as { payments: Payment[] };
  };

  const profitLoss = async (tenant: Tenant, range: { from: string; to: string }, storeId?: string, member = tenant.owner) => {
    const res = await send('get', PROFIT_LOSS, member, { query: { ...range, ...(storeId ? { storeId } : {}) } });
    expect(res.status).toBe(200);
    return res.body;
  };

  const lostLine = async (tenant: Tenant, range: { from: string; to: string }, storeId?: string) => {
    const { summary } = await profitLoss(tenant, range, storeId);
    return { writtenOff: summary.writtenOff, recovered: summary.recovered, lostBalances: summary.lostBalances, netProfit: summary.netProfit };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(OCTOBER);
    contract = await readContract(app);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('el ejemplo de Luis: octubre gana $70.000, diciembre resta $80.000, febrero suma $50.000 y en total quedan $40.000', async () => {
    const { tenant, main } = await business('pyg-luis');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    await pay(main, saleId, 50_000);

    expect(await lostLine(tenant, MONTHS.october)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 70_000 });
    expect(await lostLine(tenant, MONTHS.november)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    expect(await lostLine(tenant, MONTHS.december)).toEqual({ writtenOff: 80_000, recovered: 0, lostBalances: -80_000, netProfit: -80_000 });
    expect(await lostLine(tenant, MONTHS.january)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    expect(await lostLine(tenant, MONTHS.february)).toEqual({ writtenOff: 0, recovered: 50_000, lostBalances: 50_000, netProfit: 50_000 });

    const all = await profitLoss(tenant, MONTHS.all);
    expect(all.summary).toMatchObject({
      totalRevenue: 200_000,
      costOfGoodsSold: 130_000,
      grossProfit: 70_000,
      writtenOff: 80_000,
      recovered: 50_000,
      lostBalances: -30_000,
      netProfit: 40_000,
      netMargin: 20,
    });
    expect(all.data).toEqual([
      expect.objectContaining({ period: '2026-10-01', grossProfit: 70_000, lostBalances: 0, netProfit: 70_000 }),
      expect.objectContaining({ period: '2026-12-01', revenue: 0, lostBalances: -80_000, netProfit: -80_000 }),
      expect.objectContaining({ period: '2027-02-01', revenue: 0, lostBalances: 50_000, netProfit: 50_000 }),
    ]);
  });

  it('el día exacto: la pérdida cuenta el 15 de diciembre y el abono el 3 de febrero', async () => {
    const { tenant, main } = await business('pyg-dia');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    await pay(main, saleId, 50_000);

    expect((await lostLine(tenant, { from: '2026-12-14', to: '2026-12-14' })).lostBalances).toBe(0);
    expect((await lostLine(tenant, { from: '2026-12-15', to: '2026-12-15' })).lostBalances).toBe(-80_000);
    expect((await lostLine(tenant, { from: '2027-02-02', to: '2027-02-02' })).lostBalances).toBe(0);
    expect((await lostLine(tenant, { from: '2027-02-03', to: '2027-02-03' })).lostBalances).toBe(50_000);
  });

  it('el borde de las 23:30 de Colombia: marca y abono cuentan en el día de Colombia, no en el siguiente de UTC', async () => {
    const { tenant, main } = await business('pyg-borde');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId, MARKED_LATE);
    await pay(main, saleId, 50_000, FEBRUARY_LATE);

    expect(await lostLine(tenant, { from: '2026-12-15', to: '2026-12-15' })).toEqual({
      writtenOff: 80_000,
      recovered: 0,
      lostBalances: -80_000,
      netProfit: -80_000,
    });
    expect((await lostLine(tenant, { from: '2026-12-16', to: '2026-12-16' })).lostBalances).toBe(0);
    expect(await lostLine(tenant, { from: '2027-02-03', to: '2027-02-03' })).toEqual({
      writtenOff: 0,
      recovered: 50_000,
      lostBalances: 50_000,
      netProfit: 50_000,
    });
    expect((await lostLine(tenant, { from: '2027-02-04', to: '2027-02-04' })).lostBalances).toBe(0);
  });

  it('octubre no cambia al marcar en diciembre', async () => {
    const { tenant, main } = await business('pyg-octubre');
    const saleId = await sellToLuis(tenant, main);
    at(new Date('2026-11-20T10:00:00-05:00'));
    const before = await profitLoss(tenant, MONTHS.october);

    await markLost(tenant, saleId);

    expect(await profitLoss(tenant, MONTHS.october)).toEqual(before);
  });

  it('no sale en Entradas y salidas de dinero, salvo el abono recibido', async () => {
    const { tenant, main } = await business('pyg-caja');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    await pay(main, saleId, 50_000);
    const inflows = async (range: { from: string; to: string }) => {
      const res = await send('get', CASH_FLOW, tenant.owner, { query: range });
      expect(res.status).toBe(200);
      return res.body.summary.cashInflows;
    };

    expect(await inflows(MONTHS.october)).toBe(120_000);
    expect(await inflows(MONTHS.december)).toBe(0);
    expect(await inflows(MONTHS.february)).toBe(50_000);
  });

  describe('deshacer cuenta como recuperado ese día', () => {
    it('el mismo día la línea queda en cero', async () => {
      const { tenant, main } = await business('pyg-mismo-dia');
      const saleId = await sellToLuis(tenant, main);
      await markLost(tenant, saleId);

      await undo(tenant, saleId, SAME_DAY);

      expect(await lostLine(tenant, MONTHS.december)).toEqual({ writtenOff: 80_000, recovered: 80_000, lostBalances: 0, netProfit: 0 });
      expect((await lostLine(tenant, MONTHS.all)).netProfit).toBe(70_000);
    });

    it('otro mes no cambia el mes en que se marcó', async () => {
      const { tenant, main } = await business('pyg-otro-mes');
      const saleId = await sellToLuis(tenant, main);
      await markLost(tenant, saleId);

      await undo(tenant, saleId, JANUARY);

      expect(await lostLine(tenant, MONTHS.december)).toEqual({ writtenOff: 80_000, recovered: 0, lostBalances: -80_000, netProfit: -80_000 });
      expect(await lostLine(tenant, MONTHS.january)).toEqual({ writtenOff: 0, recovered: 80_000, lostBalances: 80_000, netProfit: 80_000 });
      expect((await lostLine(tenant, MONTHS.all)).netProfit).toBe(70_000);
    });

    it('después de un abono recuperado, deshacer recupera solo lo que seguía perdido', async () => {
      const { tenant, main } = await business('pyg-deshacer-abono');
      const saleId = await sellToLuis(tenant, main);
      await markLost(tenant, saleId);
      await pay(main, saleId, 50_000);

      await undo(tenant, saleId, FEBRUARY_LATER);

      expect(await lostLine(tenant, MONTHS.february)).toEqual({ writtenOff: 0, recovered: 80_000, lostBalances: 80_000, netProfit: 80_000 });
      expect((await lostLine(tenant, MONTHS.all)).lostBalances).toBe(0);
    });

    it('un abono después de deshacer es un abono normal y no entra en la línea', async () => {
      const { tenant, main } = await business('pyg-abono-normal');
      const saleId = await sellToLuis(tenant, main);
      await markLost(tenant, saleId);
      await undo(tenant, saleId, JANUARY);

      await pay(main, saleId, 50_000);

      expect(await lostLine(tenant, MONTHS.february)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    });

    it('volver a darlo por perdido resta otra vez lo que falta, el día de la nueva marca', async () => {
      const { tenant, main } = await business('pyg-otra-vez');
      const saleId = await sellToLuis(tenant, main);
      await markLost(tenant, saleId);
      await undo(tenant, saleId, JANUARY);

      await markLost(tenant, saleId, FEBRUARY);

      expect(await lostLine(tenant, MONTHS.january)).toMatchObject({ lostBalances: 80_000 });
      expect(await lostLine(tenant, MONTHS.february)).toMatchObject({ writtenOff: 80_000, recovered: 0, lostBalances: -80_000 });
      expect((await lostLine(tenant, MONTHS.all)).lostBalances).toBe(-80_000);
    });
  });

  it('borrar un abono recuperado después de deshacer deja el total correcto', async () => {
    const { tenant, main } = await business('pyg-borrar');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    const paid = await pay(main, saleId, 50_000);
    const recovered = paid.payments.find((payment) => payment.recovered)?.id ?? '';
    await undo(tenant, saleId, FEBRUARY_LATER);

    at(FEBRUARY_LAST);
    const removed = await send('delete', SALE_PAYMENT, main.member, { id: saleId, paymentId: recovered, key: randomUUID() });
    expect(removed.status).toBe(200);

    expect(await lostLine(tenant, MONTHS.february)).toEqual({ writtenOff: 0, recovered: 80_000, lostBalances: 80_000, netProfit: 80_000 });
    expect(await profitLoss(tenant, MONTHS.all)).toMatchObject({ summary: { writtenOff: 80_000, recovered: 80_000, lostBalances: 0, netProfit: 70_000 } });
  });

  it('anular la venta quita su pérdida y lo recuperado de todos los periodos', async () => {
    const { tenant, main } = await business('pyg-anular');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    await pay(main, saleId, 50_000);

    at(FEBRUARY_LATER);
    const cancelled = await send('post', CANCEL, tenant.owner, { id: saleId, key: randomUUID(), body: { reason: 'Devolvió el taladro' } });
    expect(cancelled.status).toBe(200);

    for (const month of [MONTHS.october, MONTHS.december, MONTHS.february, MONTHS.all]) {
      expect(await lostLine(tenant, month)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    }
  });

  it('un saldo inicial perdido o recuperado nunca entra', async () => {
    const { tenant, main } = await business('pyg-saldo-inicial');
    at(OCTOBER);
    const customer = await db.customer.create({ data: { organizationId: tenant.organization.id, firstName: 'Ferretería', lastName: 'El Tornillo' } });
    const created = await send('post', OPENING_BALANCES, tenant.owner, {
      key: randomUUID(),
      body: { customerId: customer.id, storeId: tenant.store.id, amount: 400_000, dueDate: '2026-10-02' },
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    at(MARKED);
    expect((await send('post', OPENING_WRITE_OFF, tenant.owner, { id, key: randomUUID(), body: { reason: REASON } })).status).toBe(201);
    at(FEBRUARY);
    const paid = await send('post', OPENING_PAYMENTS, main.member, { id, key: randomUUID(), body: { paymentMethodId: main.cashId, amount: 100_000 } });
    expect(paid.status).toBe(201);
    at(FEBRUARY_LATER);
    expect((await send('delete', OPENING_WRITE_OFF, tenant.owner, { id })).status).toBe(200);

    for (const month of [MONTHS.december, MONTHS.february, MONTHS.all]) {
      expect(await lostLine(tenant, month)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    }
  });

  it('el filtro de tienda incluye solo los de esa tienda y la línea puede salir a favor', async () => {
    const { tenant, main } = await business('pyg-tienda');
    const north = await db.store.create({ data: { organizationId: tenant.organization.id, name: 'Tienda Norte', address: 'Calle 2' } });
    const cashier = await fixtures.createUser('pyg-tienda-norte');
    await db.membership.create({ data: { userId: cashier.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: north.id } });
    const northCounter = await counter(tenant, north.id, 'pyg-tienda-norte', cashier);
    const centro = await sellToLuis(tenant, main);
    const norte = await sellToLuis(tenant, northCounter);
    await markLost(tenant, centro);
    await markLost(tenant, norte, SAME_DAY);
    await pay(northCounter, norte, 30_000);

    expect(await lostLine(tenant, MONTHS.december, tenant.store.id)).toMatchObject({ writtenOff: 80_000, lostBalances: -80_000 });
    expect(await lostLine(tenant, MONTHS.december, north.id)).toMatchObject({ writtenOff: 80_000, lostBalances: -80_000 });
    expect(await lostLine(tenant, MONTHS.december)).toMatchObject({ writtenOff: 160_000, lostBalances: -160_000 });
    expect(await lostLine(tenant, MONTHS.february, tenant.store.id)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    expect(await lostLine(tenant, MONTHS.february, north.id)).toEqual({ writtenOff: 0, recovered: 30_000, lostBalances: 30_000, netProfit: 30_000 });
  });

  it('otra organización no ve los saldos perdidos y el administrador no ve el reporte', async () => {
    const { tenant, main } = await business('pyg-alfa');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    const beta = await fixtures.createTenant('pyg-beta');

    expect(await lostLine(beta, MONTHS.december)).toEqual({ writtenOff: 0, recovered: 0, lostBalances: 0, netProfit: 0 });
    const res = await send('get', PROFIT_LOSS, tenant.admin, { query: MONTHS.december });
    expect(res.status).toBe(403);
  });

  it('el Excel del reporte trae la línea y la misma ganancia neta', async () => {
    const { tenant, main } = await business('pyg-excel');
    const saleId = await sellToLuis(tenant, main);
    await markLost(tenant, saleId);
    await pay(main, saleId, 50_000);
    const report = await profitLoss(tenant, MONTHS.all);

    const res = await request(app)
      .get(`${PROFIT_LOSS}/export`)
      .query(MONTHS.all)
      .set('cookie', await as(tenant.owner))
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
    const worksheet = workbook.worksheets[0]!;
    const headers = (worksheet.getRow(HEADER_ROW).values as unknown[]).slice(1) as string[];
    const rows: Array<Record<string, unknown>> = [];
    worksheet.eachRow((row, number) => {
      if (number <= HEADER_ROW) return;
      rows.push(Object.fromEntries(headers.map((header, index) => [header, row.getCell(index + 1).value])));
    });

    expect(headers).toContain('Saldos perdidos');
    expect(rows.map((row) => [row['Período'], Number(row['Saldos perdidos']), Number(row['Ganancia Neta'])])).toEqual([
      ['2026-10-01', 0, 70_000],
      ['2026-12-01', -80_000, -80_000],
      ['2027-02-01', 50_000, 50_000],
      ['Total', -30_000, report.summary.netProfit],
    ]);
    expect(report.summary.netProfit).toBe(40_000);
  });
});
