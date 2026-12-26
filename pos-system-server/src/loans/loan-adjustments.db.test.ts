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

describe('abono a capital y rebaja del prestamista por HTTP', () => {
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
  let nequi: string;
  const today = businessDayKey(new Date());
  const loanDay = addDaysToBusinessDay(today, -23);
  const firstDay = addDaysToBusinessDay(today, -22);
  const oldestUnpaid = addDaysToBusinessDay(firstDay, 20);

  const templateOf = (path: string) =>
    path
      .replace(/\/loans\/[^/]+\/payments\/[^/]+$/, '/loans/{id}/payments/{paymentId}')
      .replace(/\/loans\/[^/]+\/discounts\/[^/]+$/, '/loans/{id}/discounts/{discountId}')
      .replace(/\/loans\/[^/]+\/(payments|prepayments|discounts|plan)$/, '/loans/{id}/$1')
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
    if (path.startsWith('/api/v1/reports')) return res;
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
  const remainingDaily = (extra: object = {}) => ({
    frequency: 'DAILY',
    installments: 22,
    installmentAmount: 20_000,
    firstDate: oldestUnpaid,
    ...extra,
  });

  const newLoan = async (body: object = {}, cookie = owner): Promise<string> => {
    const res = await send('post', LOANS, cookie, {
      body: { lender: 'Don Efraín Rojas', loanDate: loanDay, principal: 1_000_000, ...body },
    });
    expect(res.status).toBe(201);
    return res.body.id;
  };
  const detail = (loanId: string, cookie = owner) => send('get', `${LOANS}/${loanId}`, cookie, { key: null });
  const pay = (loanId: string, amount: number, interest: number, paymentDate = today) =>
    send('post', `${LOANS}/${loanId}/payments`, owner, { body: { amount, interest, paymentDate, paymentMethodId: cash } });
  const prepay = (loanId: string, body: object, { cookie = owner, key = randomUUID() as string | null } = {}) =>
    send('post', `${LOANS}/${loanId}/prepayments`, cookie, {
      body: { amount: 300_000, paymentDate: today, paymentMethodId: nequi, ...body },
      key,
    });
  const discount = (loanId: string, body: object, { cookie = owner, key = randomUUID() as string | null } = {}) =>
    send('post', `${LOANS}/${loanId}/discounts`, cookie, {
      body: { amount: 100_000, discountDate: today, reason: 'Me perdonó una parte por pagar puntual', ...body },
      key,
    });
  const removePayment = (loanId: string, paymentId: string, body?: object, cookie = owner) =>
    send('delete', `${LOANS}/${loanId}/payments/${paymentId}`, cookie, { key: null, ...(body ? { body } : {}) });
  const removeDiscount = (loanId: string, discountId: string, body?: object, cookie = owner) =>
    send('delete', `${LOANS}/${loanId}/discounts/${discountId}`, cookie, { key: null, ...(body ? { body } : {}) });
  const eventsOf = (id: string, event: string) =>
    db.auditLog.findMany({ where: { targetId: id, metadata: { path: ['event'], equals: event } }, orderBy: { createdAt: 'asc' } });

  const exampleB = async (): Promise<string> => {
    const loanId = await newLoan({ plan: dailyPlan() });
    expect((await pay(loanId, 400_000, 66_660, addDaysToBusinessDay(today, -3))).status).toBe(201);
    return loanId;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Efectivo', type: 'CASH' } }))
      .id;
    nequi = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Nequi', type: 'TRANSFER' } }))
      .id;
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('abonar a capital con cuotas iguales', () => {
    it('ejemplo B: tras 20 cuotas, un abono de $300.000 con 22 cuotas de $20.000 deja $366.660 de capital', async () => {
      const loanId = await exampleB();

      const res = await prepay(loanId, { plan: remainingDaily() });

      expect(res.status).toBe(201);
      expect(res.body.payment).toMatchObject({
        kind: 'PREPAYMENT',
        amount: 300_000,
        interest: 0,
        capital: 300_000,
        paymentDate: today,
        paymentMethod: { id: nequi, name: 'Nequi' },
      });
      expect(res.body.loan).toMatchObject({
        capitalPaid: 633_340,
        interestPaid: 66_660,
        outstanding: 366_660,
        status: 'OPEN',
        plan: {
          kind: 'EQUAL',
          installments: 22,
          installmentAmount: 20_000,
          total: 440_000,
          firstDate: oldestUnpaid,
          capital: 366_660,
          interest: 73_340,
          installmentInterest: 3_334,
          installmentCapital: 16_666,
          paid: 0,
          interestPaid: 0,
          remaining: 440_000,
          overdue: 40_000,
          nextInstallment: { number: 1, dueDate: oldestUnpaid, pending: 20_000 },
        },
      });
    });

    it('los pagos anteriores quedan con el plan anterior y los nuevos cubren las cuotas del nuevo', async () => {
      const loanId = await exampleB();
      expect((await prepay(loanId, { plan: remainingDaily() })).status).toBe(201);

      const paid = await pay(loanId, 40_000, 6_668);
      const loan = await detail(loanId);

      expect(paid.body.loan.plan).toMatchObject({ paid: 40_000, interestPaid: 6_668, remaining: 400_000, overdue: 0 });
      expect(loan.body.installments).toHaveLength(22);
      expect(loan.body.installments.slice(0, 3).map((row: { status: string }) => row.status)).toEqual([
        'PAID',
        'PAID',
        'UPCOMING',
      ]);
      expect(loan.body.payments.map((payment: { kind: string }) => payment.kind)).toEqual(['PAYMENT', 'PREPAYMENT', 'PAYMENT']);
      expect(loan.body.outstanding).toBe(333_328);
    });

    it('con plan, el abono pide el plan nuevo y nada cambia sin él', async () => {
      const loanId = await exampleB();

      const res = await prepay(loanId, {});

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('Escribe el plan que te queda después del abono');
      expect((await detail(loanId)).body.payments).toHaveLength(1);
    });

    it('el plan nuevo valida contra el capital que queda, no contra el prestado', async () => {
      const loanId = await exampleB();

      const res = await prepay(loanId, { plan: remainingDaily({ installments: 18 }) });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('Con estas cuotas devuelves menos que el capital');
    });

    it('si el capital llega a cero, no pide plan, el préstamo queda pagado y sin cuotas', async () => {
      const loanId = await exampleB();

      const res = await prepay(loanId, { amount: 666_660 });

      expect(res.status).toBe(201);
      expect(res.body.loan).toMatchObject({ outstanding: 0, status: 'PAID', plan: null });
      expect((await detail(loanId)).body.installments).toEqual([]);
    });

    it('con el capital en cero no lleva plan', async () => {
      const loanId = await exampleB();

      const res = await prepay(loanId, { amount: 666_660, plan: remainingDaily() });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El capital queda en cero: el abono no lleva plan');
    });

    it('no supera el capital pendiente ni acepta fechas futuras ni medio a crédito', async () => {
      const loanId = await exampleB();
      const credit = (
        await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Fiado', type: 'CREDIT' } })
      ).id;

      const over = await prepay(loanId, { amount: 666_661 });
      const future = await prepay(loanId, { paymentDate: addDaysToBusinessDay(today, 1), plan: remainingDaily() });
      const onCredit = await prepay(loanId, { paymentMethodId: credit, plan: remainingDaily() });

      expect([over.status, future.status, onCredit.status]).toEqual([422, 422, 422]);
      expect(over.body.detail).toBe('El abono supera el capital que debes: $ 666.660');
      expect(future.body.detail).toBe('La fecha del abono no puede ser futura');
      expect((await detail(loanId)).body.payments).toHaveLength(1);
    });

    it('sin plan, el abono baja el capital y no pide plan', async () => {
      const loanId = await newLoan();

      const res = await prepay(loanId, { amount: 250_000 });

      expect(res.status).toBe(201);
      expect(res.body.loan).toMatchObject({ outstanding: 750_000, capitalPaid: 250_000, planCapital: 750_000, plan: null });
    });

    it('cuenta como pago en Entradas y salidas de dinero y no toca Pérdidas y ganancias', async () => {
      const loanId = await newLoan({ lender: 'Banco Andino' }, betaOwner);
      const betaNequi = (
        await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Nequi', type: 'TRANSFER' } })
      ).id;
      const period = { from: today, to: today };

      expect((await prepay(loanId, { amount: 200_000, paymentMethodId: betaNequi }, { cookie: betaOwner })).status).toBe(201);
      expect((await discount(loanId, { amount: 50_000 }, { cookie: betaOwner })).status).toBe(201);
      const cashFlow = await send('get', `/api/v1/reports/financial/cash-flow?from=${period.from}&to=${period.to}`, betaOwner, {
        key: null,
      });
      const profit = await send('get', `/api/v1/reports/financial/profit-loss?from=${period.from}&to=${period.to}`, betaOwner, {
        key: null,
      });

      expect(cashFlow.body.summary).toMatchObject({ loanPaymentOutflows: 200_000 });
      expect(profit.body.summary).toMatchObject({ loanInterest: 0 });
    });
  });

  describe('rebaja del prestamista', () => {
    it('ejemplo C: una rebaja de $2.000.000 con solo intereses de $240.000 deja $8.000.000 y el capital al final', async () => {
      const finalDate = addDaysToBusinessDay(today, 170);
      const loanId = await newLoan({
        lender: 'Inversiones Altamar',
        principal: 10_000_000,
        plan: { kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: firstDay, finalDate },
      });
      expect((await pay(loanId, 300_000, 300_000)).status).toBe(201);
      const nextDate = (await detail(loanId)).body.plan.nextInstallment.dueDate;

      const res = await discount(loanId, {
        amount: 2_000_000,
        plan: { kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount: 240_000, firstDate: nextDate, finalDate },
      });
      const loan = await detail(loanId);

      expect(res.status).toBe(201);
      expect(res.body.discount).toMatchObject({
        amount: 2_000_000,
        discountDate: today,
        reason: 'Me perdonó una parte por pagar puntual',
        deleteNeedsPlan: false,
      });
      expect(res.body.loan).toMatchObject({
        discounted: 2_000_000,
        capitalPaid: 0,
        interestPaid: 300_000,
        outstanding: 8_000_000,
        plan: { kind: 'INTEREST_ONLY', capital: 8_000_000, installmentAmount: 240_000, paid: 0, interestPaid: 0 },
      });
      expect(loan.body.installments.at(-1)).toMatchObject({ dueDate: finalDate, amount: 8_240_000, capital: 8_000_000 });
      expect(loan.body.installments[0]).toMatchObject({ dueDate: nextDate, amount: 240_000, pending: 240_000 });
      expect(loan.body.discounts).toEqual([expect.objectContaining({ id: res.body.discount.id, amount: 2_000_000 })]);
    });

    it('lleva motivo, no supera el capital ni acepta fechas futuras', async () => {
      const loanId = await newLoan();

      const noReason = await discount(loanId, { reason: '   ' });
      const over = await discount(loanId, { amount: 1_000_001 });
      const future = await discount(loanId, { discountDate: addDaysToBusinessDay(today, 1) });

      expect([noReason.status, over.status, future.status]).toEqual([422, 422, 422]);
      expect(over.body.detail).toBe('La rebaja supera el capital que debes: $ 1.000.000');
      expect(future.body.detail).toBe('La fecha de la rebaja no puede ser futura');
      expect((await detail(loanId)).body.discounts).toEqual([]);
    });

    it('con plan, pide el plan nuevo; si deja el capital en cero, el préstamo queda pagado', async () => {
      const loanId = await exampleB();

      const missing = await discount(loanId, {});
      const all = await discount(loanId, { amount: 666_660 });

      expect(missing.status).toBe(422);
      expect(missing.body.detail).toBe('Escribe el plan que te queda después de la rebaja');
      expect(all.body.loan).toMatchObject({ outstanding: 0, status: 'PAID', plan: null, discounted: 666_660 });
    });

    it('un préstamo con rebajas no se borra', async () => {
      const loanId = await newLoan();
      expect((await discount(loanId, {})).status).toBe(201);

      const loan = await detail(loanId);
      const res = await send('delete', `${LOANS}/${loanId}`, owner, { key: null });

      expect(loan.body.canDelete).toBe(false);
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('El préstamo tiene rebajas: no se puede borrar');
    });

    it('editar el préstamo no deja el capital por debajo de lo rebajado', async () => {
      const loanId = await newLoan();
      expect((await discount(loanId, { amount: 400_000 })).status).toBe(201);

      const res = await send('patch', `${LOANS}/${loanId}`, owner, { body: { principal: 399_999 }, key: null });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El capital no puede quedar por debajo de lo ya pagado y rebajado');
    });
  });

  describe('borrar un abono o una rebaja', () => {
    it('sin pagos en el plan nuevo, devuelve el plan anterior y sus pagos vuelven a cubrir cuotas', async () => {
      const loanId = await exampleB();
      const prepaid = await prepay(loanId, { plan: remainingDaily() });

      const res = await removePayment(loanId, prepaid.body.payment.id);

      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({
        outstanding: 666_660,
        plan: { installments: 60, firstDate: firstDay, capital: 1_000_000, paid: 400_000, remaining: 800_000 },
      });
      const [restored] = await eventsOf(loanId, 'loan_plan.restored');
      expect(restored?.oldValues).toMatchObject({ installments: 22, firstDate: oldestUnpaid });
      expect(restored?.newValues).toMatchObject({ installments: 60, firstDate: firstDay });
    });

    it('con pagos en el plan nuevo, pide el plan y lo corrige conservando esos pagos', async () => {
      const loanId = await exampleB();
      const prepaid = await prepay(loanId, { plan: remainingDaily() });
      expect((await pay(loanId, 20_000, 3_334)).status).toBe(201);
      expect((await detail(loanId)).body.payments.find((p: { kind: string }) => p.kind === 'PREPAYMENT')?.deleteNeedsPlan).toBe(
        true,
      );

      const missing = await removePayment(loanId, prepaid.body.payment.id);
      const res = await removePayment(loanId, prepaid.body.payment.id, { plan: remainingDaily({ installments: 37 }) });

      expect(missing.status).toBe(422);
      expect(missing.body.detail).toBe('El plan anterior ya no sirve: escribe el plan que queda');
      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({
        outstanding: 649_994,
        plan: { installments: 37, capital: 666_660, paid: 20_000, interestPaid: 3_334 },
      });
    });

    it('borrar la rebaja devuelve el plan anterior; repetir es 404', async () => {
      const loanId = await exampleB();
      const made = await discount(loanId, { plan: remainingDaily({ installments: 29 }) });

      const res = await removeDiscount(loanId, made.body.discount.id);
      const again = await removeDiscount(loanId, made.body.discount.id);

      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({ discounted: 0, outstanding: 666_660, plan: { installments: 60 } });
      expect(again.status).toBe(404);
    });

    it('borrar la rebaja que dejó el préstamo pagado lo reabre con su plan', async () => {
      const loanId = await exampleB();
      const made = await discount(loanId, { amount: 666_660 });

      const res = await removeDiscount(loanId, made.body.discount.id);

      expect(res.body.loan).toMatchObject({ status: 'OPEN', outstanding: 666_660, plan: { installments: 60, paid: 400_000 } });
    });
    const fromStart = (installments: number) => ({ frequency: 'DAILY', installments, installmentAmount: 20_000, firstDate: firstDay });
    const needsPlanOf = async (loanId: string) => {
      const loan = (await detail(loanId)).body;
      return [
        ...loan.payments.filter((p: { kind: string }) => p.kind === 'PREPAYMENT').map((p: { deleteNeedsPlan: boolean }) => p.deleteNeedsPlan),
        ...loan.discounts.map((d: { deleteNeedsPlan: boolean }) => d.deleteNeedsPlan),
      ];
    };

    it('borrados encadenados: el plan anterior que ya no cubre el capital no vuelve solo, se pide el plan', async () => {
      const loanId = await newLoan({ plan: fromStart(60) });
      const rebate = await discount(loanId, { amount: 600_000, plan: fromStart(20) });
      const prepaid = await prepay(loanId, { amount: 100_000, plan: fromStart(15) });

      const first = await removeDiscount(loanId, rebate.body.discount.id, { plan: fromStart(45) });
      expect(first.status).toBe(200);
      expect(first.body.loan).toMatchObject({ outstanding: 900_000, plan: { installments: 45, capital: 900_000 } });
      expect(await needsPlanOf(loanId)).toEqual([true]);

      const missing = await removePayment(loanId, prepaid.body.payment.id);
      const res = await removePayment(loanId, prepaid.body.payment.id, { plan: fromStart(50) });

      expect(missing.status).toBe(422);
      expect(missing.body.detail).toBe('El plan anterior ya no sirve: escribe el plan que queda');
      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({ outstanding: 1_000_000, plan: { installments: 50, total: 1_000_000, capital: 1_000_000 } });
    });

    it('si después del abono se subió el capital, el plan anterior no vuelve y se pide el plan', async () => {
      const loanId = await newLoan({ plan: fromStart(50) });
      const prepaid = await prepay(loanId, { amount: 500_000, plan: fromStart(30) });
      const raised = await send('patch', `${LOANS}/${loanId}`, owner, { body: { principal: 1_100_000 }, key: null });
      expect(raised.status).toBe(200);
      expect(await needsPlanOf(loanId)).toEqual([true]);

      const missing = await removePayment(loanId, prepaid.body.payment.id);
      const res = await removePayment(loanId, prepaid.body.payment.id, { plan: fromStart(55) });

      expect(missing.status).toBe(422);
      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({ outstanding: 1_100_000, plan: { installments: 55, total: 1_100_000 } });
    });

    it('el abono que dejó el capital en cero, con pagos después, pide el plan al borrarlo', async () => {
      const loanId = await newLoan({ plan: dailyPlan() });
      const earlier = await pay(loanId, 400_000, 66_660, addDaysToBusinessDay(today, -3));
      const prepaid = await prepay(loanId, { amount: 666_660 });
      expect(prepaid.body.loan).toMatchObject({ status: 'PAID', plan: null });
      expect((await removePayment(loanId, earlier.body.payment.id)).body.loan).toMatchObject({ status: 'OPEN', plan: null });
      expect((await pay(loanId, 100_000, 0)).status).toBe(201);
      expect(await needsPlanOf(loanId)).toEqual([true]);

      const missing = await removePayment(loanId, prepaid.body.payment.id);
      const res = await removePayment(loanId, prepaid.body.payment.id, { plan: fromStart(50) });

      expect(missing.status).toBe(422);
      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({ status: 'OPEN', outstanding: 900_000, plan: { installments: 50, capital: 1_000_000 } });
      expect(await eventsOf(loanId, 'loan_plan.created')).toHaveLength(2);
    });

    it('borrar un abono sin plan quita el plan que se definió después y lo avisa', async () => {
      const loanId = await newLoan();
      const prepaid = await prepay(loanId, { amount: 200_000 });
      expect((await send('post', `${LOANS}/${loanId}/plan`, owner, { body: fromStart(40), key: null })).status).toBe(200);
      const before = (await detail(loanId)).body.payments[0];
      expect(before).toMatchObject({ deleteNeedsPlan: false, deleteRemovesPlan: true });

      const res = await removePayment(loanId, prepaid.body.payment.id);

      expect(res.body.loan).toMatchObject({ outstanding: 1_000_000, plan: null });
    });

    it('solo intereses: borrar el abono devuelve el plan anterior', async () => {
      const finalDate = addDaysToBusinessDay(today, 170);
      const interestOnly = (installmentAmount: number) => ({ kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount, firstDate: firstDay, finalDate });
      const loanId = await newLoan({ principal: 10_000_000, plan: interestOnly(300_000) });
      const prepaid = await prepay(loanId, { amount: 2_000_000, plan: interestOnly(240_000) });
      expect(prepaid.body.loan).toMatchObject({ outstanding: 8_000_000, plan: { kind: 'INTEREST_ONLY', capital: 8_000_000 } });

      const res = await removePayment(loanId, prepaid.body.payment.id);

      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({
        outstanding: 10_000_000,
        plan: { kind: 'INTEREST_ONLY', installmentAmount: 300_000, capital: 10_000_000 },
      });
    });

    it('borrar una rebaja cuando el plan nuevo ya tiene pagos pide el plan', async () => {
      const loanId = await exampleB();
      const made = await discount(loanId, { plan: remainingDaily({ installments: 29 }) });
      expect((await pay(loanId, 20_000, 3_334)).status).toBe(201);
      expect(await needsPlanOf(loanId)).toEqual([true]);

      const missing = await removeDiscount(loanId, made.body.discount.id);
      const res = await removeDiscount(loanId, made.body.discount.id, { plan: remainingDaily({ installments: 34 }) });

      expect(missing.status).toBe(422);
      expect(res.status).toBe(200);
      expect(res.body.loan).toMatchObject({ discounted: 0, outstanding: 649_994, plan: { installments: 34, capital: 666_660, paid: 20_000 } });
    });
  });

  describe('Bitácora, idempotencia y permisos', () => {
    it('el abono, la rebaja, el plan nuevo y los borrados quedan en la Bitácora', async () => {
      const loanId = await exampleB();
      const prepaid = await prepay(loanId, { plan: remainingDaily(), notes: 'Abono de la prima' });
      const made = await discount(loanId, { amount: 66_660, plan: remainingDaily({ installments: 19 }) });
      await removeDiscount(loanId, made.body.discount.id);

      const [created] = await eventsOf(prepaid.body.payment.id, 'loan_prepayment.created');
      const replaced = await eventsOf(loanId, 'loan_plan.replaced');
      const [discounted] = await eventsOf(made.body.discount.id, 'loan_discount.created');
      const [removed] = await eventsOf(made.body.discount.id, 'loan_discount.deleted');

      expect(created?.newValues).toEqual({
        loanId,
        lender: 'Don Efraín Rojas',
        paymentDate: today,
        amount: 300_000,
        paymentMethodId: nequi,
        notes: 'Abono de la prima',
      });
      expect(replaced).toHaveLength(2);
      expect(replaced[0]?.oldValues).toMatchObject({ installments: 60 });
      expect(replaced[0]?.newValues).toMatchObject({ installments: 22, firstDate: oldestUnpaid });
      expect(discounted?.newValues).toEqual({
        loanId,
        lender: 'Don Efraín Rojas',
        discountDate: today,
        amount: 66_660,
        reason: 'Me perdonó una parte por pagar puntual',
      });
      expect(removed?.oldValues).toMatchObject({ amount: 66_660 });
    });

    it('repetir la misma Idempotency-Key no duplica el abono ni la rebaja; sin ella es 422', async () => {
      const loanId = await newLoan();
      const key = randomUUID();

      const [first, second] = await Promise.all([
        prepay(loanId, { amount: 100_000 }, { key }),
        prepay(loanId, { amount: 100_000 }, { key }),
      ]);
      const discountKey = randomUUID();
      const [one, two] = [await discount(loanId, {}, { key: discountKey }), await discount(loanId, {}, { key: discountKey })];
      const noKey = await prepay(loanId, { amount: 100_000 }, { key: null });

      expect(second.body).toEqual(first.body);
      expect(two.body).toEqual(one.body);
      expect(noKey.status).toBe(422);
      expect((await detail(loanId)).body).toMatchObject({ outstanding: 800_000 });
    });

    it('dos abonos a la vez nunca pasan del capital', async () => {
      const loanId = await newLoan();

      const results = await Promise.all([prepay(loanId, { amount: 600_000 }), prepay(loanId, { amount: 600_000 })]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      expect((await detail(loanId)).body.outstanding).toBe(400_000);
    });

    it('corregir un abono no cambia su monto; sí su fecha, medio y nota', async () => {
      const loanId = await newLoan();
      const prepaid = await prepay(loanId, { amount: 100_000 });
      const path = `${LOANS}/${loanId}/payments/${prepaid.body.payment.id}`;

      const amount = await send('patch', path, owner, { body: { amount: 120_000 }, key: null });
      const notes = await send('patch', path, owner, { body: { notes: 'Con la prima', paymentMethodId: cash }, key: null });

      expect(amount.status).toBe(422);
      expect(amount.body.detail).toBe('El monto de un abono no se corrige: bórralo y anótalo otra vez');
      expect(notes.status).toBe(200);
      expect(notes.body.payment).toMatchObject({ kind: 'PREPAYMENT', notes: 'Con la prima', amount: 100_000 });
    });

    it('el administrador no abona, no rebaja ni borra: 403', async () => {
      const loanId = await newLoan();
      const made = await discount(loanId, {});

      const results = [
        await prepay(loanId, {}, { cookie: admin }),
        await discount(loanId, {}, { cookie: admin }),
        await removeDiscount(loanId, made.body.discount.id, undefined, admin),
      ];

      expect(results.map((res) => res.status)).toEqual([403, 403, 403]);
    });

    it('un préstamo o una rebaja de otra organización es 404', async () => {
      const loanId = await newLoan();
      const made = await discount(loanId, {});

      const betaCash = (
        await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Caja', type: 'CASH' } })
      ).id;

      const results = [
        await prepay(loanId, { paymentMethodId: betaCash }, { cookie: betaOwner }),
        await discount(loanId, {}, { cookie: betaOwner }),
        await removeDiscount(loanId, made.body.discount.id, undefined, betaOwner),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404]);
      expect((await detail(loanId)).body.discounts).toHaveLength(1);
    });
  });
});
