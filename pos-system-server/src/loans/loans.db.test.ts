import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const LOANS = '/api/v1/loans';

interface Methods {
  cash: string;
  transfer: string;
  credit: string;
  closed: string;
}

interface LoanBody {
  id: string;
  lender: string;
  outstanding: number;
  status: string;
}

describe('préstamos por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let alphaMethods: Methods;
  let betaMethods: Methods;
  const today = businessDayKey(new Date());
  const lastMonth = addDaysToBusinessDay(today, -23);

  const templateOf = (path: string) =>
    path
      .replace(/\/loans\/lenders$/, '/loans/lenders')
      .replace(/\/loans\/(?!lenders$)[^/]+$/, '/loans/{id}');

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { body, key = randomUUID(), query }: { body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, templateOf(path));
    return res;
  };

  const record = (body: object, cookie = owner, key?: string) => send('post', LOANS, cookie, key ? { body, key } : { body });
  const list = (cookie = owner) => send('get', LOANS, cookie, { key: null });
  const detail = (id: string, cookie = owner) => send('get', `${LOANS}/${id}`, cookie, { key: null });
  const patch = (id: string, body: object, cookie = owner) => send('patch', `${LOANS}/${id}`, cookie, { body, key: null });
  const remove = (id: string, cookie = owner) => send('delete', `${LOANS}/${id}`, cookie, { key: null });
  const lenders = (q: string, cookie = owner) => send('get', `${LOANS}/lenders`, cookie, { key: null, query: { q } });
  const countOf = (tenant: Tenant) => db.loan.count({ where: { organizationId: tenant.organization.id } });
  const eventsOf = (id: string, event: string) =>
    db.auditLog.findMany({ where: { targetId: id, metadata: { path: ['event'], equals: event } } });

  const bankLoan = (methods: Methods, extra: object = {}) => ({
    lender: 'Financiera Monteverde',
    principal: 10_000_000,
    loanDate: lastMonth,
    notes: 'Crédito de libre inversión',
    disbursement: { date: lastMonth, paymentMethodId: methods.transfer, amount: 9_800_000 },
    ...extra,
  });

  const methodsFor = async (tenant: Tenant): Promise<Methods> => {
    const organizationId = tenant.organization.id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT', isActive = true) =>
      (await db.paymentMethod.create({ data: { organizationId, name, type, isActive } })).id;
    return {
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      closed: await method('Cheque viejo', 'CASH', false),
    };
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    alphaMethods = await methodsFor(alpha);
    betaMethods = await methodsFor(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('POST /loans', () => {
    it('con $10.000.000 prestados y $9.800.000 entregados se deben $10.000.000 y $200.000 son otros cobros', async () => {
      const res = await record(bankLoan(alphaMethods, { notes: '  Crédito de libre inversión  ' }));

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        lender: 'Financiera Monteverde',
        principal: 10_000_000,
        loanDate: lastMonth,
        notes: 'Crédito de libre inversión',
        disbursement: {
          date: lastMonth,
          paymentMethod: { id: alphaMethods.transfer, name: 'Transferencia', type: 'TRANSFER' },
          amount: 9_800_000,
          deducted: 200_000,
        },
        capitalPaid: 0,
        interestPaid: 0,
        discounted: 0,
        outstanding: 10_000_000,
        planCapital: 10_000_000,
        status: 'OPEN',
        canDelete: true,
        plan: null,
        createdBy: { id: alpha.owner.id, name: alpha.owner.name },
        createdAt: expect.any(String),
      });
    });

    it('sin entrada guarda solo el capital que se debe hoy, sin medio de pago ni plata entregada', async () => {
      const res = await record({ lender: 'Marta Cárdenas', principal: 1_500_000, loanDate: today });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        lender: 'Marta Cárdenas',
        principal: 1_500_000,
        notes: null,
        disbursement: null,
        outstanding: 1_500_000,
        status: 'OPEN',
      });
      const row = await db.loan.findUniqueOrThrow({ where: { id: res.body.id } });
      expect([row.disbursedOn, row.paymentMethodId, row.disbursedAmount]).toEqual([null, null, null]);
    });

    it('con entrada y sin decir cuánto entregaron, entregaron todo el capital', async () => {
      const res = await record({
        lender: 'Don Efraín Rojas',
        principal: 1_000_000,
        loanDate: lastMonth,
        disbursement: { date: lastMonth, paymentMethodId: alphaMethods.cash },
      });

      expect(res.status).toBe(201);
      expect(res.body.disbursement).toMatchObject({ amount: 1_000_000, deducted: 0 });
    });

    it('no toca la caja, el turno ni el arqueo', async () => {
      await record(bankLoan(alphaMethods, { disbursement: { date: today, paymentMethodId: alphaMethods.cash } }));

      expect(await db.cashShift.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
      expect(await db.cashMovement.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
    });

    it('queda en la Bitácora con lo que se registró', async () => {
      const res = await record(bankLoan(alphaMethods));

      const [entry] = await eventsOf(res.body.id, 'loan.created');
      expect(entry?.newValues).toEqual({
        lender: 'Financiera Monteverde',
        principal: 10_000_000,
        loanDate: lastMonth,
        notes: 'Crédito de libre inversión',
        disbursedOn: lastMonth,
        paymentMethodId: alphaMethods.transfer,
        disbursedAmount: 9_800_000,
      });
      expect(entry).toMatchObject({ action: 'CREATE', theme: 'BUSINESS', targetType: 'loan', actorUserId: alpha.owner.id });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'loan.created' }, key: null });
      expect(audit.body.data[0]).toMatchObject({
        eventLabel: 'Préstamo registrado',
        description: expect.stringMatching(
          new RegExp(
            `^Financiera Monteverde · \\$\\s10\\.000\\.000 · ${lastMonth} · entró \\$\\s9\\.800\\.000 por Transferencia el ${lastMonth} · Crédito de libre inversión$`,
          ),
        ),
      });
    });

    it.each([
      ['plata entregada mayor que el capital', () => bankLoan(alphaMethods, { disbursement: { date: lastMonth, paymentMethodId: alphaMethods.cash, amount: 10_000_001 } }), 'La plata entregada no puede superar el capital'],
      ['una fecha del préstamo futura', () => bankLoan(alphaMethods, { loanDate: addDaysToBusinessDay(today, 1), disbursement: null }), 'La fecha del préstamo no puede ser futura'],
      ['una fecha de entrada futura', () => bankLoan(alphaMethods, { loanDate: today, disbursement: { date: addDaysToBusinessDay(today, 1), paymentMethodId: alphaMethods.cash } }), 'La fecha de la entrada no puede ser futura'],
      ['una entrada anterior al préstamo', () => bankLoan(alphaMethods, { disbursement: { date: addDaysToBusinessDay(lastMonth, -1), paymentMethodId: alphaMethods.cash } }), 'La plata no pudo entrar antes de la fecha del préstamo'],
      ['un medio de tipo crédito', () => bankLoan(alphaMethods, { disbursement: { date: lastMonth, paymentMethodId: alphaMethods.credit } }), 'La entrada de un préstamo no puede ser a crédito'],
      ['un medio inactivo', () => bankLoan(alphaMethods, { disbursement: { date: lastMonth, paymentMethodId: alphaMethods.closed } }), 'El medio de pago no existe o está inactivo'],
      ['un medio de otra organización', () => bankLoan(alphaMethods, { disbursement: { date: lastMonth, paymentMethodId: betaMethods.cash } }), 'El medio de pago no existe o está inactivo'],
    ])('rechaza %s con su mensaje y no registra nada', async (_case, body, message) => {
      const before = await countOf(alpha);

      const res = await record(body());

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(message);
      expect(await countOf(alpha)).toBe(before);
    });

    it('rechaza un prestamista vacío, un capital de cero y una fecha que no existe', async () => {
      const before = await countOf(alpha);

      const blank = await record(bankLoan(alphaMethods, { lender: '   ' }));
      const zero = await record(bankLoan(alphaMethods, { principal: 0, disbursement: null }));
      const impossible = await record(bankLoan(alphaMethods, { loanDate: '2026-02-30', disbursement: null }));

      expect([blank.status, zero.status, impossible.status]).toEqual([422, 422, 422]);
      expect(await countOf(alpha)).toBe(before);
    });

    it('repetir la misma Idempotency-Key no duplica el préstamo, aunque lleguen a la vez', async () => {
      const key = randomUUID();
      const before = await countOf(alpha);

      const [first, second] = await Promise.all([record(bankLoan(alphaMethods), owner, key), record(bankLoan(alphaMethods), owner, key)]);

      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body).toEqual(first.body);
      expect(await countOf(alpha)).toBe(before + 1);
    });

    it('sin Idempotency-Key es 422', async () => {
      const res = await send('post', LOANS, owner, { body: bankLoan(alphaMethods), key: null });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
    });
  });

  describe('GET /loans', () => {
    it('suma el capital que se debe de los préstamos abiertos, sin los de otra organización ni los borrados', async () => {
      const first = await record({ lender: 'Inversiones Altamar', principal: 10_000_000, loanDate: lastMonth }, betaOwner);
      await record({ lender: 'Don Efraín Rojas', principal: 666_660, loanDate: today }, betaOwner);
      const gone = await record({ lender: 'Borrado', principal: 5_000, loanDate: today }, betaOwner);
      await remove(gone.body.id, betaOwner);
      await record({ lender: 'De alfa', principal: 1, loanDate: today });

      const res = await list(betaOwner);

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({
        outstanding: 10_666_660,
        open: 2,
        paid: 0,
        withPlan: 0,
        overdue: { amount: 0, count: 0, lines: [] },
        today: { amount: 0, count: 0 },
        upcoming: { from: today, to: addDaysToBusinessDay(today, 7), amount: 0, count: 0, lines: [] },
      });
      expect(res.body.data.map((loan: LoanBody) => loan.lender)).toEqual(['Don Efraín Rojas', 'Inversiones Altamar']);
      expect(res.body.data.map((loan: LoanBody) => loan.status)).toEqual(['OPEN', 'OPEN']);
      expect(res.body.data.at(-1).id).toBe(first.body.id);
    });
  });

  describe('GET /loans/lenders', () => {
    it('sugiere los prestamistas ya usados, sin tildes ni mayúsculas, con cuántos préstamos tiene cada uno', async () => {
      await record({ lender: 'Don Efraín Rojas', principal: 100, loanDate: today });
      await record({ lender: 'Don Efraín Rojas', principal: 200, loanDate: today });
      await record({ lender: 'Banco Andino', principal: 300, loanDate: today });

      const res = await lenders('efrain');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([{ name: 'Don Efraín Rojas', loans: 3 }]);
    });

    it('no sugiere los de otra organización', async () => {
      const res = await lenders('Altamar');

      expect(res.body.data).toEqual([]);
    });
  });

  describe('GET /loans/{id}', () => {
    it('abre el detalle del préstamo y otra organización recibe 404', async () => {
      const created = await record(bankLoan(alphaMethods));

      const mine = await detail(created.body.id);
      const theirs = await detail(created.body.id, betaOwner);

      expect(mine.status).toBe(200);
      expect(mine.body).toEqual({ ...created.body, receipts: [], payments: [], discounts: [], installments: [] });
      expect(theirs.status).toBe(404);
    });
  });

  describe('PATCH /loans/{id}', () => {
    it('corrige el prestamista y la nota, y la Bitácora guarda solo lo que cambió', async () => {
      const created = await record(bankLoan(alphaMethods));

      const res = await patch(created.body.id, { lender: 'Financiera Monteverde S.A.', notes: null });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ lender: 'Financiera Monteverde S.A.', notes: null, principal: 10_000_000 });
      const [entry] = await eventsOf(created.body.id, 'loan.updated');
      expect(entry?.oldValues).toEqual({ lender: 'Financiera Monteverde', notes: 'Crédito de libre inversión' });
      expect(entry?.newValues).toEqual({ lender: 'Financiera Monteverde S.A.', notes: null });
    });

    it('enviar lo mismo no escribe ni deja registro', async () => {
      const created = await record(bankLoan(alphaMethods));

      const res = await patch(created.body.id, { lender: 'Financiera Monteverde', principal: 10_000_000 });

      expect(res.status).toBe(200);
      expect(await eventsOf(created.body.id, 'loan.updated')).toEqual([]);
    });

    it('quita la entrada: el préstamo queda sin medio de pago ni plata entregada', async () => {
      const created = await record(bankLoan(alphaMethods));

      const res = await patch(created.body.id, { disbursement: null });

      expect(res.status).toBe(200);
      expect(res.body.disbursement).toBeNull();
      expect(res.body.outstanding).toBe(10_000_000);
    });

    it('conserva un medio de pago ya inactivo si no lo cambias', async () => {
      const method = await db.paymentMethod.create({
        data: { organizationId: alpha.organization.id, name: 'Nequi', type: 'TRANSFER' },
      });
      const created = await record(bankLoan(alphaMethods, { disbursement: { date: lastMonth, paymentMethodId: method.id } }));
      await db.paymentMethod.update({ where: { id: method.id }, data: { isActive: false } });

      const res = await patch(created.body.id, {
        disbursement: { date: lastMonth, paymentMethodId: method.id, amount: 9_500_000 },
      });
      const moved = await patch(created.body.id, {
        disbursement: { date: lastMonth, paymentMethodId: alphaMethods.closed },
      });

      expect(res.status).toBe(200);
      expect(res.body.disbursement).toMatchObject({ paymentMethod: { id: method.id }, amount: 9_500_000, deducted: 500_000 });
      expect(moved.status).toBe(422);
      expect(moved.body.detail).toBe('El medio de pago no existe o está inactivo');
    });

    it('no deja el capital por debajo de la plata entregada ni la entrada antes del préstamo', async () => {
      const created = await record(bankLoan(alphaMethods));

      const lower = await patch(created.body.id, { principal: 9_000_000 });
      const later = await patch(created.body.id, { loanDate: addDaysToBusinessDay(lastMonth, 1) });

      expect([lower.status, later.status]).toEqual([422, 422]);
      expect(lower.body.detail).toBe('La plata entregada no puede superar el capital');
      expect(later.body.detail).toBe('La plata no pudo entrar antes de la fecha del préstamo');
    });

    it('rechaza una fecha futura y un cuerpo vacío', async () => {
      const created = await record({ lender: 'Marta Cárdenas', principal: 2_000_000, loanDate: today });

      const future = await patch(created.body.id, { loanDate: addDaysToBusinessDay(today, 1) });
      const empty = await patch(created.body.id, {});

      expect([future.status, empty.status]).toEqual([422, 422]);
      expect(future.body.detail).toBe('La fecha del préstamo no puede ser futura');
    });

    it('otra organización recibe 404 y el administrador 403', async () => {
      const created = await record(bankLoan(alphaMethods));

      const theirs = await patch(created.body.id, { lender: 'X' }, betaOwner);
      const admins = await patch(created.body.id, { lender: 'X' }, admin);

      expect([theirs.status, admins.status]).toEqual([404, 403]);
      expect((await db.loan.findUniqueOrThrow({ where: { id: created.body.id } })).lender).toBe('Financiera Monteverde');
    });
  });

  describe('DELETE /loans/{id}', () => {
    it('lo borra con borrado lógico, sale de la lista y queda en la Bitácora; repetir es 404', async () => {
      const created = await record(bankLoan(alphaMethods, { lender: 'Para borrar' }));

      const res = await remove(created.body.id);
      const again = await remove(created.body.id);
      const listed = await list();

      expect([res.status, again.status]).toEqual([200, 404]);
      expect(res.body).toEqual({ id: created.body.id });
      expect((await db.loan.findUniqueOrThrow({ where: { id: created.body.id } })).isDeleted).toBe(true);
      expect(listed.body.data.map((loan: LoanBody) => loan.id)).not.toContain(created.body.id);
      const [entry] = await eventsOf(created.body.id, 'loan.deleted');
      expect(entry?.oldValues).toMatchObject({ lender: 'Para borrar', principal: 10_000_000 });
    });

    it('otra organización recibe 404 y el préstamo sigue', async () => {
      const created = await record(bankLoan(alphaMethods));

      const res = await remove(created.body.id, betaOwner);

      expect(res.status).toBe(404);
      expect((await db.loan.findUniqueOrThrow({ where: { id: created.body.id } })).isDeleted).toBe(false);
    });

    it('dos borrados a la vez: uno borra y el otro es 404, con un solo registro', async () => {
      const created = await record(bankLoan(alphaMethods));

      const results = await Promise.all([remove(created.body.id), remove(created.body.id)]);

      expect(results.map((res) => res.status).sort()).toEqual([200, 404]);
      expect(await eventsOf(created.body.id, 'loan.deleted')).toHaveLength(1);
    });
  });

  it('el administrador no ve, no registra ni busca prestamistas: 403 y nada cambia', async () => {
    const before = await countOf(alpha);
    const created = await record(bankLoan(alphaMethods));

    const results = [
      await record(bankLoan(alphaMethods), admin),
      await list(admin),
      await detail(created.body.id, admin),
      await lenders('Fin', admin),
      await remove(created.body.id, admin),
    ];

    expect(results.map((res) => res.status)).toEqual([403, 403, 403, 403, 403]);
    expect(await countOf(alpha)).toBe(before + 1);
  });

  it('@pos/api-client registra un préstamo y lo lee en la lista', async () => {
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const created = await unwrap(
        api.POST('/api/v1/loans', {
          params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
          body: { lender: 'Banco Andino', principal: 3_000_000, loanDate: today, disbursement: null },
        }),
      );
      const loans = await unwrap(api.GET('/api/v1/loans'));

      expect(loans.data.map((loan) => loan.id)).toContain(created.id);
    } finally {
      await server.close();
    }
  });
});
