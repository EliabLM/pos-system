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

describe('pagos de un préstamo por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let methods: Methods;
  let betaCash: string;
  const today = businessDayKey(new Date());
  const loanDay = addDaysToBusinessDay(today, -23);
  const yesterday = addDaysToBusinessDay(today, -1);

  const templateOf = (path: string) =>
    path
      .replace(/\/audit-logs\/[^/]+$/, '/audit-logs/{id}')
      .replace(/\/loans\/[^/]+\/payments\/[^/]+$/, '/loans/{id}/payments/{paymentId}')
      .replace(/\/loans\/[^/]+\/payments$/, '/loans/{id}/payments')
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

  const newLoan = async (principal = 1_000_000, cookie = owner, lender = 'Don Efraín Rojas'): Promise<string> => {
    const res = await send('post', LOANS, cookie, {
      body: { lender, principal, loanDate: loanDay, notes: 'Para surtir diciembre' },
    });
    expect(res.status).toBe(201);
    return res.body.id;
  };
  const pay = (loanId: string, body: object, cookie = owner, key?: string) =>
    send('post', `${LOANS}/${loanId}/payments`, cookie, key ? { body, key } : { body });
  const patchPayment = (loanId: string, paymentId: string, body: object, cookie = owner) =>
    send('patch', `${LOANS}/${loanId}/payments/${paymentId}`, cookie, { body, key: null });
  const removePayment = (loanId: string, paymentId: string, cookie = owner) =>
    send('delete', `${LOANS}/${loanId}/payments/${paymentId}`, cookie, { key: null });
  const detail = (loanId: string, cookie = owner) => send('get', `${LOANS}/${loanId}`, cookie, { key: null });
  const patchLoan = (loanId: string, body: object) => send('patch', `${LOANS}/${loanId}`, owner, { body, key: null });
  const removeLoan = (loanId: string) => send('delete', `${LOANS}/${loanId}`, owner, { key: null });
  const paymentsOf = (loanId: string) => db.loanPayment.count({ where: { loanId, isDeleted: false } });
  const eventsOf = (id: string, event: string) =>
    db.auditLog.findMany({ where: { targetId: id, metadata: { path: ['event'], equals: event } } });

  const installment = (extra: object = {}) => ({
    amount: 20_000,
    interest: 3_333,
    paymentDate: yesterday,
    paymentMethodId: methods.cash,
    notes: 'Cuota del 22',
    ...extra,
  });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    const organizationId = alpha.organization.id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT', isActive = true) =>
      (await db.paymentMethod.create({ data: { organizationId, name, type, isActive } })).id;
    methods = {
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      closed: await method('Cheque viejo', 'CASH', false),
    };
    betaCash = (await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Efectivo', type: 'CASH' } }))
      .id;
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('POST /loans/{id}/payments', () => {
    it('un pago de $20.000 con $3.333 de intereses baja $16.667 de capital', async () => {
      const loanId = await newLoan();

      const res = await pay(loanId, installment({ notes: '  Cuota del 22  ' }));

      expect(res.status).toBe(201);
      expect(res.body.payment).toEqual({
        id: expect.any(String),
        kind: 'PAYMENT',
        deleteNeedsPlan: false,
        deleteRemovesPlan: false,
        paymentDate: yesterday,
        amount: 20_000,
        interest: 3_333,
        capital: 16_667,
        paymentMethod: { id: methods.cash, name: 'Efectivo', type: 'CASH' },
        notes: 'Cuota del 22',
        receipts: [],
        createdBy: { id: alpha.owner.id, name: alpha.owner.name },
        createdAt: expect.any(String),
      });
      expect(res.body.loan).toMatchObject({
        id: loanId,
        capitalPaid: 16_667,
        interestPaid: 3_333,
        outstanding: 983_333,
        status: 'OPEN',
        canDelete: false,
      });
    });

    it('el detalle trae los pagos, del más reciente al más viejo, y lo pagado en intereses', async () => {
      const loanId = await newLoan();
      await pay(loanId, installment({ paymentDate: loanDay, amount: 60_000, interest: 9_999 }));
      await pay(loanId, installment());

      const res = await detail(loanId);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ capitalPaid: 66_668, interestPaid: 13_332, outstanding: 933_332 });
      expect(res.body.payments.map((payment: { paymentDate: string; capital: number }) => [payment.paymentDate, payment.capital])).toEqual([
        [yesterday, 16_667],
        [loanDay, 50_001],
      ]);
    });

    it('sin intereses, todo el pago es capital', async () => {
      const loanId = await newLoan(300_000);

      const res = await pay(loanId, { amount: 100_000, paymentMethodId: methods.transfer });

      expect(res.status).toBe(201);
      expect(res.body.payment).toMatchObject({ amount: 100_000, interest: 0, capital: 100_000, paymentDate: today });
      expect(res.body.loan.outstanding).toBe(200_000);
    });

    it('un pago puede ser todo de intereses, y el capital no baja', async () => {
      const loanId = await newLoan(10_000_000);

      const res = await pay(loanId, installment({ amount: 300_000, interest: 300_000 }));

      expect(res.status).toBe(201);
      expect(res.body.payment.capital).toBe(0);
      expect(res.body.loan).toMatchObject({ outstanding: 10_000_000, interestPaid: 300_000 });
    });

    it('pagar una parte y luego Pagar todo: el capital que falta más los intereses deja el préstamo pagado', async () => {
      const loanId = await newLoan();
      await pay(loanId, installment());

      const res = await pay(loanId, installment({ amount: 1_023_333, interest: 40_000, paymentDate: today, notes: null }));

      expect(res.status).toBe(201);
      expect(res.body.payment).toMatchObject({ capital: 983_333, interest: 40_000 });
      expect(res.body.loan).toMatchObject({ capitalPaid: 1_000_000, interestPaid: 43_333, outstanding: 0, status: 'PAID' });
      const list = await send('get', LOANS, owner, { key: null });
      expect(list.body.data.find((loan: { id: string }) => loan.id === loanId)).toMatchObject({ status: 'PAID' });
    });

    it('no toca la caja, el turno ni el arqueo', async () => {
      const loanId = await newLoan();

      await pay(loanId, installment({ paymentDate: today }));

      expect(await db.cashShift.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
      expect(await db.cashMovement.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
    });

    it('queda en la Bitácora con lo que se pagó', async () => {
      const loanId = await newLoan();

      const res = await pay(loanId, installment());

      const [entry] = await eventsOf(res.body.payment.id, 'loan_payment.created');
      expect(entry?.newValues).toEqual({
        loanId,
        lender: 'Don Efraín Rojas',
        paymentDate: yesterday,
        amount: 20_000,
        interest: 3_333,
        capital: 16_667,
        paymentMethodId: methods.cash,
        notes: 'Cuota del 22',
      });
      expect(entry).toMatchObject({ action: 'CREATE', theme: 'BUSINESS', targetType: 'loan_payment', actorUserId: alpha.owner.id });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'loan_payment.created' }, key: null });
      expect(audit.body.data[0]).toMatchObject({
        eventLabel: 'Pago de préstamo registrado',
        description: expect.stringMatching(
          new RegExp(
            `^Don Efraín Rojas · \\$\\s20\\.000: \\$\\s16\\.667 de capital y \\$\\s3\\.333 de intereses · ${yesterday} · Efectivo · Cuota del 22$`,
          ),
        ),
      });
    });

    it('el detalle de la Bitácora nombra el préstamo por su prestamista', async () => {
      const loanId = await newLoan(1_000_000, owner, 'Banco Bitácora');
      const res = await pay(loanId, installment());
      const [entry] = await eventsOf(res.body.payment.id, 'loan_payment.created');

      const shown = await send('get', `/api/v1/audit-logs/${entry?.id}`, owner, { key: null });

      expect(shown.status).toBe(200);
      expect(shown.body.changes).toContainEqual({ field: 'loanId', label: 'Préstamo', before: null, after: 'Banco Bitácora' });
    });

    it.each([
      ['intereses mayores que el pago', () => installment({ interest: 20_001 }), 'Los intereses no pueden superar el monto del pago'],
      ['una fecha futura', () => installment({ paymentDate: addDaysToBusinessDay(today, 1) }), 'La fecha del pago no puede ser futura'],
      ['un medio de tipo crédito', () => installment({ paymentMethodId: methods.credit }), 'Un pago de préstamo no se hace a crédito'],
      ['un medio inactivo', () => installment({ paymentMethodId: methods.closed }), 'El medio de pago no existe o está inactivo'],
      ['un medio de otra organización', () => installment({ paymentMethodId: betaCash }), 'El medio de pago no existe o está inactivo'],
    ])('rechaza %s con su mensaje y no guarda nada', async (_case, body, message) => {
      const loanId = await newLoan();

      const res = await pay(loanId, body());

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(message);
      expect(await paymentsOf(loanId)).toBe(0);
    });

    it('la parte de capital no supera el capital que debes', async () => {
      const loanId = await newLoan(100_000);
      await pay(loanId, installment({ amount: 60_000, interest: 0 }));

      const over = await pay(loanId, installment({ amount: 50_000, interest: 9_999 }));
      const exact = await pay(loanId, installment({ amount: 50_000, interest: 10_000 }));

      expect(over.status).toBe(422);
      expect(over.body.detail).toMatch(/^La parte de capital supera el capital que debes: \$\s40\.000$/);
      expect(exact.status).toBe(201);
      expect(exact.body.loan).toMatchObject({ outstanding: 0, status: 'PAID' });
    });

    it('rechaza un monto de cero, intereses negativos y una fecha que no existe', async () => {
      const loanId = await newLoan();

      const zero = await pay(loanId, installment({ amount: 0, interest: 0 }));
      const negative = await pay(loanId, installment({ interest: -1 }));
      const impossible = await pay(loanId, installment({ paymentDate: '2026-02-30' }));

      expect([zero.status, negative.status, impossible.status]).toEqual([422, 422, 422]);
      expect(await paymentsOf(loanId)).toBe(0);
    });

    it('Pagar todo que ya no deja el capital en cero es 409 y no guarda nada', async () => {
      const loanId = await newLoan(100_000);
      await pay(loanId, installment({ amount: 30_000, interest: 0 }));

      const stale = await pay(loanId, installment({ amount: 110_000, interest: 10_000, payOff: true }));
      const fresh = await pay(loanId, installment({ amount: 80_000, interest: 10_000, payOff: true }));

      expect(stale.status).toBe(409);
      expect(stale.body.detail).toMatch(/^El capital que debes cambió: ahora es \$\s70\.000$/);
      expect(fresh.status).toBe(201);
      expect(fresh.body.loan).toMatchObject({ outstanding: 0, status: 'PAID' });
      expect(await paymentsOf(loanId)).toBe(2);
    });

    it('dos pagos a la vez nunca pasan del capital: uno entra y el otro ve lo que quedó', async () => {
      const loanId = await newLoan(1_000_000);

      const results = await Promise.all([
        pay(loanId, installment({ amount: 600_000, interest: 0 })),
        pay(loanId, installment({ amount: 600_000, interest: 0 })),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      expect(results.find((res) => res.status === 422)?.body.detail).toMatch(/\$\s400\.000$/);
      expect((await detail(loanId)).body.outstanding).toBe(400_000);
    });

    it('repetir la misma Idempotency-Key no duplica el pago, aunque lleguen a la vez', async () => {
      const loanId = await newLoan();
      const key = randomUUID();

      const [first, second] = await Promise.all([pay(loanId, installment(), owner, key), pay(loanId, installment(), owner, key)]);

      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body).toEqual(first.body);
      expect(await paymentsOf(loanId)).toBe(1);
    });

    it('sin Idempotency-Key es 422', async () => {
      const loanId = await newLoan();

      const res = await send('post', `${LOANS}/${loanId}/payments`, owner, { body: installment(), key: null });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
    });

    it('un préstamo borrado o de otra organización es 404', async () => {
      const gone = await newLoan();
      await removeLoan(gone);
      const theirs = await newLoan(1_000_000, betaOwner, 'Inversiones Altamar');

      const deleted = await pay(gone, installment());
      const foreign = await pay(theirs, installment());

      expect([deleted.status, foreign.status]).toEqual([404, 404]);
      expect(await paymentsOf(theirs)).toBe(0);
    });
  });

  describe('PATCH /loans/{id}/payments/{paymentId}', () => {
    it('corregir el reparto de un pago reabre el préstamo pagado, y la Bitácora guarda solo lo que cambió', async () => {
      const loanId = await newLoan(100_000);
      const first = await pay(loanId, installment({ amount: 60_000, interest: 0 }));
      await pay(loanId, installment({ amount: 40_000, interest: 0 }));

      const res = await patchPayment(loanId, first.body.payment.id, { interest: 10_000 });

      expect(res.status).toBe(200);
      expect(res.body.payment).toMatchObject({ amount: 60_000, interest: 10_000, capital: 50_000 });
      expect(res.body.loan).toMatchObject({ outstanding: 10_000, status: 'OPEN', interestPaid: 10_000 });
      const [entry] = await eventsOf(first.body.payment.id, 'loan_payment.updated');
      expect(entry?.oldValues).toEqual({ interest: 0 });
      expect(entry?.newValues).toEqual({ interest: 10_000 });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'loan_payment.updated' }, key: null });
      expect(audit.body.data[0].description).toMatch(/^Don Efraín Rojas · intereses \$\s0 → \$\s10\.000$/);
    });

    it('la parte de capital corregida no supera el capital que debes más la de ese pago', async () => {
      const loanId = await newLoan(100_000);
      const first = await pay(loanId, installment({ amount: 60_000, interest: 0 }));
      await pay(loanId, installment({ amount: 30_000, interest: 0 }));

      const over = await patchPayment(loanId, first.body.payment.id, { amount: 70_001 });
      const fits = await patchPayment(loanId, first.body.payment.id, { amount: 70_000 });

      expect(over.status).toBe(422);
      expect(over.body.detail).toMatch(/^La parte de capital supera el capital que debes: \$\s70\.000$/);
      expect(fits.status).toBe(200);
      expect(fits.body.loan).toMatchObject({ outstanding: 0, status: 'PAID' });
    });

    it('valida solo lo que cambia: conserva un medio ya inactivo, pero no deja intereses mayores que el monto', async () => {
      const nequi = await db.paymentMethod.create({
        data: { organizationId: alpha.organization.id, name: 'Nequi', type: 'TRANSFER' },
      });
      const loanId = await newLoan();
      const paid = await pay(loanId, installment({ paymentMethodId: nequi.id }));
      await db.paymentMethod.update({ where: { id: nequi.id }, data: { isActive: false } });

      const noted = await patchPayment(loanId, paid.body.payment.id, { notes: 'Le pagué a la hija', paymentMethodId: nequi.id });
      const moved = await patchPayment(loanId, paid.body.payment.id, { paymentMethodId: methods.closed });
      const lower = await patchPayment(loanId, paid.body.payment.id, { amount: 3_000 });
      const future = await patchPayment(loanId, paid.body.payment.id, { paymentDate: addDaysToBusinessDay(today, 1) });

      expect(noted.status).toBe(200);
      expect(noted.body.payment).toMatchObject({ notes: 'Le pagué a la hija', paymentMethod: { id: nequi.id } });
      expect([moved.status, lower.status, future.status]).toEqual([422, 422, 422]);
      expect(moved.body.detail).toBe('El medio de pago no existe o está inactivo');
      expect(lower.body.detail).toBe('Los intereses no pueden superar el monto del pago');
      expect(future.body.detail).toBe('La fecha del pago no puede ser futura');
    });

    it('enviar lo mismo no escribe ni deja registro; un cuerpo vacío es 422', async () => {
      const loanId = await newLoan();
      const paid = await pay(loanId, installment());

      const same = await patchPayment(loanId, paid.body.payment.id, { amount: 20_000, interest: 3_333 });
      const empty = await patchPayment(loanId, paid.body.payment.id, {});

      expect([same.status, empty.status]).toEqual([200, 422]);
      expect(await eventsOf(paid.body.payment.id, 'loan_payment.updated')).toEqual([]);
    });

    it('un pago de otro préstamo, de otra organización o borrado es 404', async () => {
      const loanId = await newLoan();
      const other = await newLoan();
      const paid = await pay(loanId, installment());

      const wrongLoan = await patchPayment(other, paid.body.payment.id, { notes: 'x' });
      const foreign = await patchPayment(loanId, paid.body.payment.id, { notes: 'x' }, betaOwner);
      await removePayment(loanId, paid.body.payment.id);
      const removed = await patchPayment(loanId, paid.body.payment.id, { notes: 'x' });

      expect([wrongLoan.status, foreign.status, removed.status]).toEqual([404, 404, 404]);
    });
  });

  describe('DELETE /loans/{id}/payments/{paymentId}', () => {
    it('borrar el pago que dejó el préstamo pagado lo vuelve pendiente; queda en la Bitácora y repetir es 404', async () => {
      const loanId = await newLoan(100_000);
      await pay(loanId, installment({ amount: 30_000, interest: 0 }));
      const last = await pay(loanId, installment({ amount: 75_000, interest: 5_000 }));

      const res = await removePayment(loanId, last.body.payment.id);
      const again = await removePayment(loanId, last.body.payment.id);

      expect([res.status, again.status]).toEqual([200, 404]);
      expect(res.body.loan).toMatchObject({ outstanding: 70_000, status: 'OPEN', interestPaid: 0 });
      expect((await db.loanPayment.findUniqueOrThrow({ where: { id: last.body.payment.id } })).isDeleted).toBe(true);
      expect((await detail(loanId)).body.payments).toHaveLength(1);
      const [entry] = await eventsOf(last.body.payment.id, 'loan_payment.deleted');
      expect(entry?.oldValues).toMatchObject({ loanId, amount: 75_000, interest: 5_000, capital: 70_000 });
    });

    it('sin pagos, el préstamo se puede borrar otra vez', async () => {
      const loanId = await newLoan();
      const paid = await pay(loanId, installment());

      const blocked = await removeLoan(loanId);
      await removePayment(loanId, paid.body.payment.id);
      const allowed = await removeLoan(loanId);

      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toBe('El préstamo tiene pagos: no se puede borrar');
      expect(allowed.status).toBe(200);
    });
  });

  describe('el préstamo con pagos', () => {
    it('editar el préstamo no deja el capital por debajo de lo ya pagado', async () => {
      const loanId = await newLoan(100_000);
      await pay(loanId, installment({ amount: 65_000, interest: 5_000 }));

      const lower = await patchLoan(loanId, { principal: 59_999 });
      const exact = await patchLoan(loanId, { principal: 60_000 });

      expect(lower.status).toBe(422);
      expect(lower.body.detail).toBe('El capital no puede quedar por debajo de lo ya pagado y rebajado');
      expect(exact.status).toBe(200);
      expect(exact.body).toMatchObject({ outstanding: 0, status: 'PAID' });
    });

    it('borrar el préstamo y pagarlo a la vez: o se borra sin pago, o se paga y no se borra', async () => {
      const loanId = await newLoan();

      const [removed, paid] = await Promise.all([removeLoan(loanId), pay(loanId, installment())]);

      const outcome = [removed.status, paid.status];
      expect([
        [200, 404],
        [409, 201],
      ]).toContainEqual(outcome);
      const row = await db.loan.findUniqueOrThrow({ where: { id: loanId } });
      expect(row.isDeleted).toBe(outcome[0] === 200);
      expect(await paymentsOf(loanId)).toBe(outcome[0] === 200 ? 0 : 1);
    });
  });

  it('el administrador no registra, corrige ni borra pagos: 403 y nada cambia', async () => {
    const loanId = await newLoan();
    const paid = await pay(loanId, installment());

    const results = [
      await pay(loanId, installment(), admin),
      await patchPayment(loanId, paid.body.payment.id, { notes: 'x' }, admin),
      await removePayment(loanId, paid.body.payment.id, admin),
    ];

    expect(results.map((res) => res.status)).toEqual([403, 403, 403]);
    expect(await paymentsOf(loanId)).toBe(1);
  });

  it('@pos/api-client registra un pago y lee el préstamo con su capital nuevo', async () => {
    const server = await listen(app);
    try {
      const loanId = await newLoan(500_000, betaOwner, 'Banco Andino');
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const created = await unwrap(
        api.POST('/api/v1/loans/{id}/payments', {
          params: { path: { id: loanId }, header: { 'Idempotency-Key': newIdempotencyKey() } },
          body: { amount: 120_000, interest: 20_000, paymentMethodId: betaCash },
        }),
      );
      const loan = await unwrap(api.GET('/api/v1/loans/{id}', { params: { path: { id: loanId } } }));

      expect(created.loan.outstanding).toBe(400_000);
      expect(loan.payments.map((payment) => payment.id)).toEqual([created.payment.id]);
    } finally {
      await server.close();
    }
  });
});
