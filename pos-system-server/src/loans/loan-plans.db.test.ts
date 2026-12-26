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

describe('plan de cuotas iguales de un préstamo por HTTP', () => {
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
  const loanDay = addDaysToBusinessDay(today, -23);
  const firstDay = addDaysToBusinessDay(today, -22);

  const templateOf = (path: string) =>
    path
      .replace(/\/loans\/[^/]+\/payments\/[^/]+$/, '/loans/{id}/payments/{paymentId}')
      .replace(/\/loans\/[^/]+\/payments$/, '/loans/{id}/payments')
      .replace(/\/loans\/[^/]+\/plan$/, '/loans/{id}/plan')
      .replace(/\/loans\/(?!lenders$)[^/]+$/, '/loans/{id}');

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

  const dailyPlan = (extra: object = {}) => ({
    frequency: 'DAILY',
    installments: 60,
    installmentAmount: 20_000,
    firstDate: firstDay,
    monthlyRate: 10,
    ...extra,
  });
  const bankPlan = (extra: object = {}) => ({
    frequency: 'MONTHLY',
    installments: 12,
    installmentAmount: 1_000_000,
    firstDate: addDaysToBusinessDay(today, 1),
    ...extra,
  });

  const createLoan = (body: object, cookie = owner) =>
    send('post', LOANS, cookie, { body: { lender: 'Don Efraín Rojas', loanDate: loanDay, ...body } });
  const newLoan = async (body: object = {}): Promise<string> => {
    const res = await createLoan({ principal: 1_000_000, ...body });
    expect(res.status).toBe(201);
    return res.body.id;
  };
  const setPlan = (loanId: string, body: object, cookie = owner) =>
    send('post', `${LOANS}/${loanId}/plan`, cookie, { body, key: null });
  const removePlan = (loanId: string, cookie = owner) => send('delete', `${LOANS}/${loanId}/plan`, cookie, { key: null });
  const detail = (loanId: string, cookie = owner) => send('get', `${LOANS}/${loanId}`, cookie, { key: null });
  const pay = (loanId: string, amount: number, interest: number, paymentDate = today) =>
    send('post', `${LOANS}/${loanId}/payments`, owner, { body: { amount, interest, paymentDate, paymentMethodId: cash } });
  const eventsOf = (id: string, event: string) =>
    db.auditLog.findMany({ where: { targetId: id, metadata: { path: ['event'], equals: event } }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Efectivo', type: 'CASH' } }))
      .id;
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('registrar con plan', () => {
    it('ejemplo B: $1.000.000 al 10 % en 60 cuotas diarias de $20.000 devuelven $1.200.000', async () => {
      const res = await createLoan({ principal: 1_000_000, plan: dailyPlan() });

      expect(res.status).toBe(201);
      expect(res.body.plan).toEqual({
        kind: 'EQUAL',
        finalDate: null,
        frequency: 'DAILY',
        installments: 60,
        installmentAmount: 20_000,
        total: 1_200_000,
        firstDate: firstDay,
        monthlyRate: 10,
        interest: 200_000,
        installmentCapital: 16_667,
        installmentInterest: 3_333,
        lastInstallment: 20_000,
        lastDate: addDaysToBusinessDay(firstDay, 59),
        capital: 1_000_000,
        paid: 0,
        interestPaid: 0,
        remaining: 1_200_000,
        overdue: 440_000,
        nextInstallment: { number: 1, dueDate: firstDay, pending: 20_000 },
        nextDue: { number: 23, dueDate: today, pending: 20_000 },
      });
      const loan = await detail(res.body.id);
      expect(loan.body.installments).toHaveLength(60);
      expect(loan.body.installments[0]).toEqual({
        number: 1,
        dueDate: firstDay,
        amount: 20_000,
        capital: 16_667,
        interest: 3_333,
        pending: 20_000,
        status: 'OVERDUE',
      });
      expect(loan.body.installments[22]).toMatchObject({ dueDate: today, status: 'UPCOMING' });
    });

    it('un pago de $60.000 cubre 3 cuotas, primero la más vieja; uno menor deja el resto pendiente', async () => {
      const loanId = await newLoan({ plan: dailyPlan() });
      expect((await pay(loanId, 400_000, 66_660)).status).toBe(201);

      const three = await pay(loanId, 60_000, 9_999);

      expect(three.body.loan).toMatchObject({
        outstanding: 616_659,
        plan: { paid: 460_000, remaining: 740_000, overdue: 0, nextInstallment: { number: 24, pending: 20_000 } },
      });
      const half = await pay(loanId, 10_000, 1_666);
      expect(half.body.loan.plan).toMatchObject({ remaining: 730_000, nextInstallment: { number: 24, pending: 10_000 } });
      const installments = (await detail(loanId)).body.installments;
      expect(installments.slice(20, 24).map((item: { status: string; pending: number }) => [item.status, item.pending])).toEqual([
        ['PAID', 0],
        ['PAID', 0],
        ['PAID', 0],
        ['UPCOMING', 10_000],
      ]);
    });

    it('ejemplo A: tras 5 cuotas de $1.000.000 con lo propuesto se deben $5.833.335 y faltan $7.000.000', async () => {
      const loanId = await newLoan({ principal: 10_000_000, plan: bankPlan() });
      for (let index = 0; index < 5; index += 1) expect((await pay(loanId, 1_000_000, 166_667)).status).toBe(201);

      const loan = (await detail(loanId)).body;

      expect(loan.outstanding).toBe(5_833_335);
      expect(loan.plan).toMatchObject({ interest: 2_000_000, installmentInterest: 166_667, remaining: 7_000_000, overdue: 0 });
      expect(loan.installments.filter((item: { status: string }) => item.status === 'PAID')).toHaveLength(5);
    });

    it('acepta un préstamo sin intereses', async () => {
      const res = await createLoan({ principal: 600_000, plan: bankPlan({ installments: 6, installmentAmount: 100_000 }) });
      expect(res.status).toBe(201);
      expect(res.body.plan).toMatchObject({ total: 600_000, interest: 0, installmentInterest: 0, monthlyRate: null });
    });

    it('si terminan las cuotas y queda capital, el préstamo sigue abierto sin nada vencido', async () => {
      const loanId = await newLoan({ principal: 300_000, plan: bankPlan({ installments: 3, installmentAmount: 110_000 }) });
      for (let index = 0; index < 3; index += 1) expect((await pay(loanId, 110_000, 20_000)).status).toBe(201);

      const loan = (await detail(loanId)).body;

      expect(loan).toMatchObject({ status: 'OPEN', outstanding: 30_000 });
      expect(loan.plan).toMatchObject({ remaining: 30_000, overdue: 0, nextInstallment: null });
    });

    it('con el capital en cero las cuotas que faltaban desaparecen', async () => {
      const loanId = await newLoan({ plan: dailyPlan() });
      const res = await send('post', `${LOANS}/${loanId}/payments`, owner, {
        body: { amount: 1_050_000, interest: 50_000, paymentMethodId: cash, payOff: true },
      });
      expect(res.body.loan).toMatchObject({ status: 'PAID', plan: { remaining: 0, overdue: 0, nextInstallment: null } });
      expect((await detail(loanId)).body.installments).toHaveLength(52);
    });

    it('sin plan, nunca sale vencido', async () => {
      const loanId = await newLoan();
      const loan = (await detail(loanId)).body;
      expect(loan.plan).toBeNull();
      expect(loan.installments).toEqual([]);
    });

    it('rechaza devolver menos que el capital, más de 400 cuotas y una primera cuota antes del préstamo', async () => {
      const results = await Promise.all([
        createLoan({ principal: 1_000_000, plan: dailyPlan({ installmentAmount: 15_000 }) }),
        createLoan({ principal: 1_000_000, plan: dailyPlan({ installments: 401, installmentAmount: 3_000 }) }),
        createLoan({ principal: 1_000_000, plan: dailyPlan({ firstDate: addDaysToBusinessDay(loanDay, -1) }) }),
        createLoan({ principal: 1_000_000, plan: dailyPlan({ total: 1_180_000 }) }),
      ]);
      const messageOf = (res: { body: { detail: string; errors?: { message: string }[] } }) =>
        res.body.errors?.[0]?.message ?? res.body.detail;
      expect(results.map((res) => [res.status, messageOf(res)])).toEqual([
        [422, 'Con estas cuotas devuelves menos que el capital'],
        [422, 'El número de cuotas va de 1 a 400'],
        [422, 'La primera cuota no puede ser antes del préstamo'],
        [422, 'El total no cuadra con las cuotas: la última quedaría en cero o mayor que las demás'],
      ]);
    });

    it('acepta 400 cuotas y el total con la última cuota menor', async () => {
      const many = await createLoan({ principal: 1_000_000, plan: dailyPlan({ installments: 400, installmentAmount: 3_000 }) });
      const odd = await createLoan({ principal: 1_000_000, plan: dailyPlan({ total: 1_190_000 }) });
      expect([many.status, odd.status]).toEqual([201, 201]);
      expect(odd.body.plan).toMatchObject({ total: 1_190_000, lastInstallment: 10_000, interest: 190_000 });
    });

    it('sin intereses, $1.000.000 en 3 cuotas de $333.333 se guarda: la última es lo que reste', async () => {
      const plan = dailyPlan({ installments: 3, installmentAmount: 333_333, monthlyRate: null });
      const res = await createLoan({ principal: 1_000_000, plan });
      expect(res.status).toBe(201);
      expect(res.body.plan).toMatchObject({ total: 1_000_000, interest: 0, lastInstallment: 333_334 });
    });

    it('un plan que no cabe en la base responde 422, no 500', async () => {
      const plan = dailyPlan({ installments: 400, installmentAmount: 9_000_000_000, monthlyRate: null });
      const res = await createLoan({ principal: 1_000_000, plan });
      expect([res.status, res.body.detail]).toEqual([422, 'El total del plan es demasiado grande']);
    });

    it('el registro queda en la Bitácora con su plan', async () => {
      const res = await createLoan({ principal: 1_000_000, plan: dailyPlan() });
      const [entry] = await eventsOf(res.body.id, 'loan_plan.created');
      const shown = await request(app).get(`/api/v1/audit-logs/${entry?.id}`).set('cookie', owner);
      expect(shown.body.changes).toContainEqual(expect.objectContaining({ field: 'frequency', after: 'Diaria' }));
      expect(entry?.newValues).toEqual({
        lender: 'Don Efraín Rojas',
        kind: 'EQUAL',
        finalDate: null,
        frequency: 'DAILY',
        installments: 60,
        installmentAmount: 20_000,
        total: 1_200_000,
        firstDate: firstDay,
        monthlyRate: 10,
      });
    });
  });

  describe('POST /loans/{id}/plan', () => {
    it('define el plan después de registrar el préstamo y cuenta los pagos que ya tenía', async () => {
      const loanId = await newLoan();
      await pay(loanId, 40_000, 6_666);

      const res = await setPlan(loanId, dailyPlan());

      expect(res.status).toBe(200);
      expect(res.body.plan).toMatchObject({ paid: 40_000, remaining: 1_160_000, nextInstallment: { number: 3 } });
      expect(await eventsOf(loanId, 'loan_plan.created')).toHaveLength(1);
    });

    it('corregir el plan conserva los pagos y deja en la Bitácora lo anterior y lo nuevo', async () => {
      const loanId = await newLoan({ plan: dailyPlan() });
      await pay(loanId, 60_000, 9_999);

      const res = await setPlan(loanId, dailyPlan({ installments: 50, installmentAmount: 24_000, monthlyRate: null }));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ capitalPaid: 50_001, plan: { total: 1_200_000, paid: 60_000, remaining: 1_140_000 } });
      expect((await detail(loanId)).body.payments).toHaveLength(1);
      const [entry] = await eventsOf(loanId, 'loan_plan.updated');
      expect(entry?.oldValues).toMatchObject({ installments: 60, installmentAmount: 20_000, monthlyRate: 10 });
      expect(entry?.newValues).toMatchObject({ installments: 50, installmentAmount: 24_000, monthlyRate: null });
    });

    it('el mismo plan otra vez no escribe nada', async () => {
      const loanId = await newLoan({ plan: dailyPlan() });
      const res = await setPlan(loanId, dailyPlan());
      expect(res.status).toBe(200);
      expect(await eventsOf(loanId, 'loan_plan.updated')).toEqual([]);
    });

    it('rechaza un plan que devuelve menos que el capital', async () => {
      const loanId = await newLoan();
      const res = await setPlan(loanId, dailyPlan({ installments: 40 }));
      expect([res.status, res.body.detail]).toEqual([422, 'Con estas cuotas devuelves menos que el capital']);
    });
  });

  describe('plan de solo intereses', () => {
    const monthly = (extra: object = {}) => ({
      kind: 'INTEREST_ONLY',
      frequency: 'MONTHLY',
      installmentAmount: 300_000,
      firstDate: addDaysToBusinessDay(today, -20),
      finalDate: addDaysToBusinessDay(today, 140),
      ...extra,
    });
    const interestOnly = async (extra: object = {}) => newLoan({ principal: 10_000_000, plan: monthly(extra) });
    const installmentsOf = async (loanId: string) => (await detail(loanId)).body.installments;

    it('ejemplo C: $10.000.000 y $300.000 cada mes, con el capital completo en la última fecha', async () => {
      const res = await createLoan({
        principal: 10_000_000,
        plan: monthly({ firstDate: '2030-01-05', finalDate: '2030-06-05', monthlyRate: 3 }),
      });

      expect(res.status).toBe(201);
      expect(res.body.plan).toMatchObject({
        kind: 'INTEREST_ONLY',
        frequency: 'MONTHLY',
        installments: 6,
        installmentAmount: 300_000,
        total: 11_800_000,
        firstDate: '2030-01-05',
        monthlyRate: 3,
        interest: 1_800_000,
        installmentCapital: 0,
        installmentInterest: 300_000,
        lastInstallment: 10_300_000,
        lastDate: '2030-06-05',
        capital: 10_000_000,
        paid: 0,
        interestPaid: 0,
        remaining: 11_800_000,
        overdue: 0,
        nextInstallment: { number: 1, dueDate: '2030-01-05', pending: 300_000 },
      });
      const rows = await installmentsOf(res.body.id);
      expect(rows.map((row: { dueDate: string; amount: number; capital: number; interest: number }) => [row.dueDate, row.amount, row.capital, row.interest])).toEqual([
        ['2030-01-05', 300_000, 0, 300_000],
        ['2030-02-05', 300_000, 0, 300_000],
        ['2030-03-05', 300_000, 0, 300_000],
        ['2030-04-05', 300_000, 0, 300_000],
        ['2030-05-05', 300_000, 0, 300_000],
        ['2030-06-05', 10_300_000, 10_000_000, 300_000],
      ]);
    });

    it('un plan guardado se lee igual y la fecha final queda guardada', async () => {
      const loanId = await interestOnly();
      const saved = await db.loan.findFirstOrThrow({ where: { id: loanId } });
      expect([saved.planKind, saved.planInstallment?.toNumber(), saved.planFinalDate?.toISOString().slice(0, 10)]).toEqual([
        'INTEREST_ONLY',
        300_000,
        addDaysToBusinessDay(today, 140),
      ]);
    });

    it('pagar cada cuota solo con intereses deja el capital intacto y baja lo que falta', async () => {
      const loanId = await interestOnly();
      const first = await pay(loanId, 300_000, 300_000);
      expect(first.status).toBe(201);
      expect(first.body.loan).toMatchObject({
        outstanding: 10_000_000,
        capitalPaid: 0,
        interestPaid: 300_000,
        plan: { paid: 300_000, remaining: 11_800_000 },
      });
      expect((await installmentsOf(loanId))[0]).toMatchObject({ status: 'PAID', pending: 0 });
    });

    it('la última cuota cubre todo el capital y deja el préstamo pagado', async () => {
      const loanId = await interestOnly({ firstDate: addDaysToBusinessDay(today, -10), finalDate: today });
      const plan = (await detail(loanId)).body.plan;
      expect([plan.installments, plan.lastInstallment, plan.nextInstallment.pending]).toEqual([2, 10_300_000, 300_000]);
      expect((await pay(loanId, 300_000, 300_000)).status).toBe(201);
      const last = await pay(loanId, 10_300_000, 300_000);
      expect(last.status).toBe(201);
      expect(last.body.loan).toMatchObject({ status: 'PAID', outstanding: 0, plan: { remaining: 0, nextInstallment: null } });
    });

    it('un pago de $1.000.000 en la última cuota con $300.000 de intereses deja $700.000 de capital abonado', async () => {
      const loanId = await interestOnly({ firstDate: addDaysToBusinessDay(today, -10), finalDate: today });
      await pay(loanId, 300_000, 300_000);
      const res = await pay(loanId, 1_000_000, 300_000);
      expect(res.body.loan).toMatchObject({
        outstanding: 9_300_000,
        plan: { paid: 1_300_000, remaining: 9_300_000, nextInstallment: { number: 2, pending: 9_300_000 } },
      });
    });

    it('un abono de capital antes de la última cuota no paga cuotas de intereses', async () => {
      const loanId = await newLoan({
        principal: 10_000_000,
        loanDate: addDaysToBusinessDay(today, -80),
        plan: monthly({ firstDate: addDaysToBusinessDay(today, -70) }),
      });
      const res = await pay(loanId, 5_000_000, 0);
      expect(res.status).toBe(201);
      expect(res.body.loan).toMatchObject({ outstanding: 5_000_000, plan: { overdue: 900_000, nextInstallment: { number: 1, pending: 300_000 } } });
      const rows = await installmentsOf(loanId);
      expect(rows.slice(0, 3).map((row: { status: string; pending: number }) => [row.status, row.pending])).toEqual([
        ['OVERDUE', 300_000],
        ['OVERDUE', 300_000],
        ['OVERDUE', 300_000],
      ]);
      expect(rows[rows.length - 1]).toMatchObject({ pending: 5_300_000 });
      expect(res.body.loan.plan.remaining).toBe(5_000_000 + 300_000 * rows.length);
    });

    it('pasar de cuotas iguales a solo intereses con pagos hechos cubre los intereses solo con su parte de intereses', async () => {
      const loanId = await newLoan({
        principal: 10_000_000,
        loanDate: addDaysToBusinessDay(today, -80),
        plan: bankPlan({ firstDate: addDaysToBusinessDay(today, -70) }),
      });
      await pay(loanId, 1_000_000, 166_667);

      const res = await setPlan(loanId, monthly({ firstDate: addDaysToBusinessDay(today, -70) }));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ outstanding: 9_166_667 });
      const rows = await installmentsOf(loanId);
      expect(rows[0]).toMatchObject({ status: 'OVERDUE', pending: 133_333 });
      expect(rows[rows.length - 1].pending).toBe(300_000 + 9_166_667);
    });

    it('lo vencido son los intereses sin pagar de las cuotas pasadas', async () => {
      const loanId = await newLoan({
        principal: 10_000_000,
        loanDate: addDaysToBusinessDay(today, -80),
        plan: monthly({ firstDate: addDaysToBusinessDay(today, -70) }),
      });
      const loan = (await detail(loanId)).body;
      expect(loan.plan).toMatchObject({ overdue: 900_000, nextInstallment: { number: 1, pending: 300_000 } });
      await pay(loanId, 600_000, 600_000);
      expect((await detail(loanId)).body.plan).toMatchObject({ overdue: 300_000 });
    });

    it('corregir el plan de solo intereses conserva los pagos', async () => {
      const loanId = await interestOnly();
      await pay(loanId, 300_000, 300_000);

      const res = await setPlan(loanId, monthly({ installmentAmount: 250_000, finalDate: addDaysToBusinessDay(today, 200) }));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        interestPaid: 300_000,
        plan: { kind: 'INTEREST_ONLY', installmentAmount: 250_000, paid: 300_000 },
      });
      expect((await detail(loanId)).body.payments).toHaveLength(1);
      const [entry] = await eventsOf(loanId, 'loan_plan.updated');
      expect(entry?.oldValues).toMatchObject({ kind: 'INTEREST_ONLY', installmentAmount: 300_000 });
      expect(entry?.newValues).toMatchObject({ kind: 'INTEREST_ONLY', installmentAmount: 250_000 });
    });

    it('se puede pasar de cuotas iguales a solo intereses y de vuelta', async () => {
      const loanId = await newLoan({ principal: 10_000_000, plan: bankPlan() });
      const toInterest = await setPlan(loanId, monthly());
      expect(toInterest.body.plan).toMatchObject({ kind: 'INTEREST_ONLY', lastInstallment: 10_300_000 });
      const back = await setPlan(loanId, bankPlan());
      expect(back.body.plan).toMatchObject({ kind: 'EQUAL', installments: 12, total: 12_000_000, lastInstallment: 1_000_000 });
      const saved = await db.loan.findFirstOrThrow({ where: { id: loanId } });
      expect([saved.planKind, saved.planFinalDate]).toEqual(['EQUAL', null]);
    });

    it('el mismo plan otra vez no escribe nada', async () => {
      const loanId = await interestOnly();
      await setPlan(loanId, monthly());
      expect(await eventsOf(loanId, 'loan_plan.updated')).toEqual([]);
    });

    it('el registro y la corrección quedan en la Bitácora con la fecha final', async () => {
      const loanId = await interestOnly();
      const [entry] = await eventsOf(loanId, 'loan_plan.created');
      expect(entry?.newValues).toMatchObject({
        kind: 'INTEREST_ONLY',
        installments: 7,
        installmentAmount: 300_000,
        finalDate: addDaysToBusinessDay(today, 140),
      });
      const shown = await request(app).get(`/api/v1/audit-logs/${entry?.id}`).set('cookie', owner);
      expect(shown.body.changes).toContainEqual(expect.objectContaining({ field: 'kind', after: 'Solo intereses' }));
    });

    it('rechaza intereses en cero, fecha final antes de la primera, más de 400 cuotas y fecha inválida', async () => {
      const results = await Promise.all([
        createLoan({ principal: 1_000_000, plan: monthly({ installmentAmount: 0 }) }),
        createLoan({ principal: 1_000_000, plan: monthly({ finalDate: addDaysToBusinessDay(today, -50) }) }),
        createLoan({ principal: 1_000_000, plan: monthly({ frequency: 'DAILY', finalDate: addDaysToBusinessDay(today, 400) }) }),
        createLoan({ principal: 1_000_000, plan: monthly({ finalDate: '2030-02-30' }) }),
        createLoan({ principal: 1_000_000, plan: monthly({ firstDate: addDaysToBusinessDay(loanDay, -1) }) }),
        createLoan({ principal: 1_000_000, plan: monthly({ finalDate: undefined }) }),
      ]);
      const messageOf = (res: { body: { detail: string; errors?: { message: string }[] } }) =>
        res.body.errors?.[0]?.message ?? res.body.detail;
      expect(results.map((res) => [res.status, messageOf(res)])).toEqual([
        [422, 'El valor de la cuota debe ser mayor a 0'],
        [422, 'La fecha final no puede ser antes de la primera cuota'],
        [422, 'El número de cuotas va de 1 a 400'],
        [422, 'Usa el formato AAAA-MM-DD'],
        [422, 'La primera cuota no puede ser antes del préstamo'],
        [422, 'Escribe la fecha final'],
      ]);
    });

    it('un plan de cuotas iguales sin número de cuotas responde 422', async () => {
      const res = await createLoan({ principal: 1_000_000, plan: { frequency: 'MONTHLY', installmentAmount: 100_000, firstDate: today } });
      expect([res.status, res.body.errors?.[0]?.message ?? res.body.detail]).toEqual([422, 'Escribe el número de cuotas']);
    });

    it('subir el capital sigue siendo posible: la última cuota lo lleva completo', async () => {
      const loanId = await interestOnly();
      const res = await send('patch', `${LOANS}/${loanId}`, owner, { body: { principal: 12_000_000 }, key: null });
      expect(res.status).toBe(200);
      const plan = (await detail(loanId)).body.plan;
      expect([plan.lastInstallment, plan.total]).toEqual([12_300_000, 12_000_000 + 300_000 * plan.installments]);
    });

    it('el administrador no lo ve ni lo cambia, y otra organización recibe 404', async () => {
      const loanId = await interestOnly();
      const results = await Promise.all([
        createLoan({ principal: 1_000_000, plan: monthly() }, admin),
        setPlan(loanId, monthly(), admin),
        setPlan(loanId, monthly({ installmentAmount: 100_000 }), betaOwner),
      ]);
      expect(results.map((res) => res.status)).toEqual([403, 403, 404]);
      expect((await detail(loanId)).body.plan).toMatchObject({ installmentAmount: 300_000 });
    });
  });

  describe('DELETE /loans/{id}/plan', () => {
    it('quitar el plan conserva los pagos, nunca sale vencido y queda en la Bitácora', async () => {
      const loanId = await newLoan({ plan: dailyPlan() });
      await pay(loanId, 20_000, 3_333);

      const res = await removePlan(loanId);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ plan: null, capitalPaid: 16_667 });
      expect((await detail(loanId)).body).toMatchObject({ installments: [], payments: [expect.anything()] });
      const [entry] = await eventsOf(loanId, 'loan_plan.removed');
      expect(entry?.oldValues).toMatchObject({ lender: 'Don Efraín Rojas', installments: 60 });
      const again = await removePlan(loanId);
      expect(again.status).toBe(200);
      expect(await eventsOf(loanId, 'loan_plan.removed')).toHaveLength(1);
    });
  });

  it('el capital no puede subir por encima de lo que devuelve el plan', async () => {
    const loanId = await newLoan({ plan: dailyPlan() });
    const res = await send('patch', `${LOANS}/${loanId}`, owner, { body: { principal: 1_300_000 }, key: null });
    expect([res.status, res.body.detail]).toEqual([422, 'Con estas cuotas devuelves menos que el capital']);
  });

  it('el administrador no ve ni cambia el plan: 403', async () => {
    const loanId = await newLoan();
    const results = await Promise.all([
      createLoan({ principal: 1_000_000, plan: dailyPlan() }, admin),
      setPlan(loanId, dailyPlan(), admin),
      removePlan(loanId, admin),
    ]);
    expect(results.map((res) => res.status)).toEqual([403, 403, 403]);
    expect((await detail(loanId)).body.plan).toBeNull();
  });

  it('un préstamo de otra organización es 404', async () => {
    const loanId = await newLoan({ plan: dailyPlan() });
    const results = await Promise.all([setPlan(loanId, dailyPlan(), betaOwner), removePlan(loanId, betaOwner)]);
    expect(results.map((res) => res.status)).toEqual([404, 404]);
    expect((await detail(loanId)).body.plan).not.toBeNull();
  });
});
