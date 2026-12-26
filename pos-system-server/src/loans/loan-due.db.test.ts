import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const LOANS = '/api/v1/loans';
const SUMMARY = '/api/v1/loans/summary';
const PAYABLES = '/api/v1/accounts-payable';
const OPENING_BALANCES = '/api/v1/opening-balances';

interface LoanBody {
  lender: string;
  status: string;
  plan: { overdue: number; nextInstallment: { dueDate: string; pending: number } | null; nextDue: { number: number; dueDate: string; pending: number } | null } | null;
}

describe('vencido, cuota de hoy y próximos 7 días de los préstamos por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let cash: string;
  const today = businessDayKey(new Date());
  const day = (days: number) => addDaysToBusinessDay(today, days);

  const templateOf = (path: string) =>
    path.replace(/\/loans\/(?!lenders$|summary$)[^/]+\/payments$/, '/loans/{id}/payments').replace(/\/loans\/(?!lenders$|summary$)[^/]+$/, '/loans/{id}');

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { body, key = randomUUID() }: { body?: object; key?: string | null } = {},
  ) => {
    let pending = request(app)[method](path).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, templateOf(path));
    return res;
  };

  const record = async (body: object, cookie = owner) => {
    const res = await send('post', LOANS, cookie, { body });
    if (res.status !== 201) throw new Error(`loan ${res.status}: ${res.text}`);
    return res.body.id as string;
  };
  const list = (cookie = owner) => send('get', LOANS, cookie, { key: null });
  const summary = (cookie = owner) => send('get', SUMMARY, cookie, { key: null });
  const daily = (firstDate: string, extra: object = {}) => ({
    frequency: 'DAILY',
    installments: 60,
    installmentAmount: 20_000,
    firstDate,
    monthlyRate: 10,
    ...extra,
  });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Efectivo', type: 'CASH' } })).id;

    await record({ lender: 'Don Efraín Rojas', principal: 1_000_000, loanDate: day(-30), plan: daily(day(-2)) });
    await record({
      lender: 'Financiera Monteverde',
      principal: 10_000_000,
      loanDate: day(-20),
      plan: { frequency: 'MONTHLY', installments: 12, installmentAmount: 1_000_000, firstDate: day(20) },
    });
    await record({
      lender: 'Inversiones Altamar',
      principal: 10_000_000,
      loanDate: day(-10),
      plan: { kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: day(25), finalDate: day(150) },
    });
    await record({ lender: 'Marta Cárdenas', principal: 2_000_000, loanDate: today });
    const paid = await record({ lender: 'Crédito Nueva Era', principal: 100_000, loanDate: day(-8), plan: daily(day(-5), { installments: 10, installmentAmount: 10_000, monthlyRate: undefined }) });
    const closed = await send('post', `${LOANS}/${paid}/payments`, owner, {
      body: { amount: 100_000, interest: 0, paymentMethodId: cash, payOff: true },
    });
    if (closed.status !== 201) throw new Error(`payoff ${closed.status}: ${closed.text}`);
    const gone = await record({ lender: 'Borrado', principal: 50_000, loanDate: day(-9), plan: daily(day(-3), { installments: 5, installmentAmount: 10_000, monthlyRate: undefined }) });
    expect((await send('delete', `${LOANS}/${gone}`, owner, { key: null })).status).toBe(200);

    await record({ lender: 'De beta', principal: 90_000, loanDate: day(-9), plan: daily(day(-3), { installments: 9, installmentAmount: 10_000, monthlyRate: undefined }) }, betaOwner);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('ejemplo B al día: 8 cuotas diarias de $20.000 son $160.000 y la de hoy es $20.000', async () => {
    const res = await summary();

    expect(res.status).toBe(200);
    expect(res.body.upcoming).toMatchObject({ from: today, to: day(7), amount: 160_000, count: 8 });
    expect(res.body.upcoming.lines).toEqual([
      {
        loanId: expect.any(String),
        lender: 'Don Efraín Rojas',
        frequency: 'DAILY',
        count: 8,
        amount: 160_000,
        installmentAmount: 20_000,
        firstDate: today,
        lastDate: day(7),
      },
    ]);
    expect(res.body.today).toEqual({ amount: 20_000, count: 1 });
  });

  it('dos cuotas diarias atrasadas son $40.000 vencidos, en una sola línea del prestamista', async () => {
    const res = await summary();

    expect(res.body.overdue.amount).toBe(40_000);
    expect(res.body.overdue.count).toBe(2);
    expect(res.body.overdue.lines).toHaveLength(1);
    expect(res.body.overdue.lines[0]).toMatchObject({ lender: 'Don Efraín Rojas', count: 2, amount: 40_000, firstDate: day(-2), lastDate: day(-1) });
  });

  it('cuenta solo préstamos abiertos con plan: sin plan, pagados y borrados no entran', async () => {
    const res = await summary();

    expect(res.body.withPlan).toBe(3);
    expect(res.body).toMatchObject({ outstanding: 23_000_000, open: 4, paid: 1 });
  });

  it('el resumen de la lista trae las mismas cifras que el del Panel', async () => {
    const [panel, full] = await Promise.all([summary(), list()]);

    expect(full.body.summary).toEqual(panel.body);
  });

  it('la lista pone primero el préstamo con algo vencido aunque sea el más viejo, y deja los pagados al final', async () => {
    const res = await list();

    expect(res.body.data.map((loan: LoanBody) => loan.lender)).toEqual([
      'Don Efraín Rojas',
      'Marta Cárdenas',
      'Inversiones Altamar',
      'Financiera Monteverde',
      'Crédito Nueva Era',
    ]);
    const first = res.body.data[0] as LoanBody;
    expect(first.plan?.overdue).toBe(40_000);
    expect(first.plan?.nextInstallment).toEqual({ number: 1, dueDate: day(-2), pending: 20_000 });
    expect(first.plan?.nextDue).toEqual({ number: 3, dueDate: today, pending: 20_000 });
    expect(res.body.data[1].plan).toBeNull();
  });

  it('otra organización ve solo lo suyo', async () => {
    const res = await summary(betaOwner);

    expect(res.body.overdue).toMatchObject({ amount: 30_000, count: 3 });
    expect(res.body.overdue.lines.map((line: { lender: string }) => line.lender)).toEqual(['De beta']);
    expect(res.body.upcoming).toMatchObject({ amount: 60_000, count: 6 });
    expect(res.body.withPlan).toBe(1);
  });

  it('un administrador recibe 403 en la lista y en el resumen', async () => {
    expect((await summary(admin)).status).toBe(403);
    expect((await list(admin)).status).toBe(403);
  });

  it('sin sesión es 401', async () => {
    const res = await request(app).get(SUMMARY);

    expect(res.status).toBe(401);
  });

  it('las cifras de Cuentas por pagar no cambian por los préstamos', async () => {
    const supplier = await db.supplier.create({ data: { organizationId: alpha.organization.id, name: 'Distribuidora La Sabana' } });
    const opened = await send('post', OPENING_BALANCES, owner, {
      body: {
        supplierId: supplier.id,
        amount: 450_000,
        date: day(-24),
        plan: { frequency: 'WEEKLY', installmentAmount: 150_000, firstDate: day(-7) },
      },
    });
    expect(opened.status).toBe(201);

    const res = await send('get', PAYABLES, owner, { key: null });

    expect(res.body).toEqual({
      total: 450_000,
      overdue: 150_000,
      overdueSuppliers: 1,
      suppliers: 1,
      upcoming: { from: today, to: day(7), amount: 300_000, count: 2 },
    });
    expect((await summary()).body.upcoming).toMatchObject({ from: today, to: day(7), amount: 160_000 });
  });
});
