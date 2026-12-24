import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDaysToBusinessDay, businessDayKey, businessDayStart } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const PREVIEW = '/api/v1/suppliers/{id}/payment-allocation';
const SPLIT = '/api/v1/suppliers/{id}/payments';
const ACCOUNT = '/api/v1/suppliers/{id}/accounts-payable';
const PAYMENTS = '/api/v1/purchases/{id}/payments';
const PAYMENT = '/api/v1/purchases/{id}/payments/{paymentId}';
const PURCHASE = '/api/v1/purchases/{id}';

interface Line {
  purchaseId: string;
  amount: number;
}

describe('pago repartido entre las compras de un proveedor por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let transfer: string;
  let credit: string;
  const today = businessDayKey(new Date());
  const day = (offset: number) => addDaysToBusinessDay(today, offset);
  const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
  let counter = 0;

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    {
      id = '',
      paymentId = '',
      body,
      query,
      key = randomUUID(),
    }: { id?: string; paymentId?: string; body?: object; query?: object; key?: string | null } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id).replace('{paymentId}', paymentId)).set('cookie', cookie);
    if (method === 'post' && key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  interface Debt {
    supplierId: string;
    total: number;
    date?: string;
    plan?: { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string };
    status?: 'PENDING' | 'RECEIVED';
    tracked?: boolean;
    kind?: 'PURCHASE' | 'OPENING_BALANCE';
  }

  const seed = async (debt: Debt): Promise<string> => {
    counter += 1;
    const purchase = await db.purchase.create({
      data: {
        organizationId: alpha.organization.id,
        supplierId: debt.supplierId,
        purchaseNumber: `${debt.kind === 'OPENING_BALANCE' ? 'SALDO' : 'REP'}-T${counter}`,
        total: debt.total,
        status: debt.status ?? 'RECEIVED',
        kind: debt.kind ?? 'PURCHASE',
        paymentsTracked: debt.tracked ?? true,
        purchaseDate: businessDayStart(debt.date ?? day(-10)),
        planFrequency: debt.plan?.frequency ?? null,
        planInstallment: debt.plan?.installment ?? null,
        planFirstDate: debt.plan ? asDate(debt.plan.firstDate) : null,
        receivedDate: (debt.status ?? 'RECEIVED') === 'RECEIVED' ? new Date() : null,
      },
    });
    return purchase.id;
  };

  const supplier = async (name: string, organizationId = alpha.organization.id) =>
    (await db.supplier.create({ data: { organizationId, name, taxId: `NIT-REP-${++counter}` } })).id;

  const twoDebts = async () => {
    const supplierId = await supplier(`Distribuidora ${randomUUID().slice(0, 6)}`);
    const first = await seed({ supplierId, total: 500_000, date: day(-5), plan: { frequency: 'ONCE', installment: null, firstDate: day(3) } });
    const second = await seed({ supplierId, total: 300_000, date: day(-20), plan: { frequency: 'ONCE', installment: null, firstDate: day(10) } });
    return { supplierId, first, second };
  };

  const preview = (supplierId: string, amount: number, cookie = owner) => send('get', PREVIEW, cookie, { id: supplierId, query: { amount } });

  const linesOf = (body: { lines: Line[] }): Line[] => body.lines.map(({ purchaseId, amount }) => ({ purchaseId, amount }));

  const pay = (supplierId: string, amount: number, allocation: Line[], extra: object = {}, key?: string) =>
    send('post', SPLIT, owner, { id: supplierId, body: { amount, paymentMethodId: transfer, allocation, ...extra }, key: key ?? randomUUID() });

  const livePayments = (supplierId: string) =>
    db.supplierPayment.findMany({ where: { supplierId, isDeleted: false }, orderBy: { amount: 'desc' } });

  const balanceOf = async (id: string) => (await send('get', PURCHASE, owner, { id })).body.balance as number;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('rep-alfa');
    beta = await fixtures.createTenant('rep-beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    transfer = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Transferencia', type: 'TRANSFER' } })).id;
    credit = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Crédito', type: 'CREDIT' } })).id;
  });

  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await db.paymentMethod.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  it('con $500.000 y $300.000, un pago de $600.000 deja la primera en 0 y la segunda en $200.000 si la primera vence antes', async () => {
    const { supplierId, first, second } = await twoDebts();

    const seen = await preview(supplierId, 600_000);
    const saved = await pay(supplierId, 600_000, linesOf(seen.body));

    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ amount: 600_000, balance: 800_000 });
    expect(seen.body.lines).toEqual([
      expect.objectContaining({ purchaseId: first, amount: 500_000, remaining: 0, installmentsCovered: 1, installmentsLeft: 0 }),
      expect.objectContaining({ purchaseId: second, amount: 100_000, remaining: 200_000, installmentsCovered: 0, installmentsLeft: 1 }),
    ]);
    expect(saved.status).toBe(201);
    expect(saved.body).toMatchObject({ amount: 600_000, balance: 200_000 });
    expect(saved.body.payments.map((payment: Line) => [payment.purchaseId, payment.amount])).toEqual([
      [first, 500_000],
      [second, 100_000],
    ]);
    expect([await balanceOf(first), await balanceOf(second)]).toEqual([0, 200_000]);
  });

  it('lo que no tiene plan va al final, por fecha, y no toca compras pendientes ni sin datos de pago', async () => {
    const supplierId = await supplier('Distribuidora La Sabana');
    const opening = await seed({ supplierId, total: 450_000, kind: 'OPENING_BALANCE', date: day(-30) });
    const newer = await seed({ supplierId, total: 90_000, date: day(-2) });
    const planned = await seed({
      supplierId,
      total: 2_400_000,
      date: day(-12),
      plan: { frequency: 'WEEKLY', installment: 600_000, firstDate: day(-5) },
    });
    await seed({ supplierId, total: 511_200, status: 'PENDING' });
    await seed({ supplierId, total: 865_000, tracked: false });

    const seen = await preview(supplierId, 2_570_000);

    expect(seen.body.balance).toBe(2_940_000);
    expect(seen.body.lines).toEqual([
      expect.objectContaining({ purchaseId: planned, amount: 2_400_000, remaining: 0, installmentsCovered: 4, installmentsPending: 4, installmentsLeft: 0 }),
      expect.objectContaining({ purchaseId: opening, amount: 170_000, remaining: 280_000, plan: false, kind: 'OPENING_BALANCE', balanceDate: day(-30) }),
    ]);
    expect(seen.body.lines.map((line: Line) => line.purchaseId)).not.toContain(newer);
  });

  it('si el reparto cambió al guardar no guarda nada y pide revisarlo; con la vista previa nueva sí guarda', async () => {
    const { supplierId, first, second } = await twoDebts();
    const seen = await preview(supplierId, 600_000);
    await send('post', PAYMENTS, owner, { id: first, body: { amount: 200_000, paymentMethodId: transfer } });

    const stale = await pay(supplierId, 600_000, linesOf(seen.body));
    const again = await preview(supplierId, 600_000);
    const saved = await pay(supplierId, 600_000, linesOf(again.body));

    expect(stale.status).toBe(409);
    expect(stale.body.detail).toBe(
      'El reparto cambió: alguien registró otro pago mientras tanto. No se guardó nada: revisa cómo queda y confirma',
    );
    expect(linesOf(again.body)).toEqual([
      { purchaseId: first, amount: 300_000 },
      { purchaseId: second, amount: 300_000 },
    ]);
    expect(saved.status).toBe(201);
    expect((await livePayments(supplierId)).map((payment) => Number(payment.amount))).toEqual([300_000, 300_000, 200_000]);
  });

  it('dos pagos repartidos a la vez nunca pasan del saldo: uno entra y el otro se rechaza sin guardar nada', async () => {
    const { supplierId, first, second } = await twoDebts();
    const seen = linesOf((await preview(supplierId, 600_000)).body);

    const results = await Promise.all([pay(supplierId, 600_000, seen), pay(supplierId, 600_000, seen)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
    expect(results.find((res) => res.status === 422)?.body.detail).toBe('El pago supera el saldo con el proveedor: $ 200.000');
    expect((await livePayments(supplierId)).map((payment) => Number(payment.amount))).toEqual([500_000, 100_000]);
    expect([await balanceOf(first), await balanceOf(second)]).toEqual([0, 200_000]);
  });

  it('el monto no puede pasar del saldo del proveedor, ni en la vista previa ni al guardar: 422 antes que 409', async () => {
    const { supplierId, first, second } = await twoDebts();
    const empty = await supplier('Sin deudas');

    const over = await preview(supplierId, 800_000.01);
    const saved = await pay(supplierId, 900_000, [
      { purchaseId: first, amount: 500_000 },
      { purchaseId: second, amount: 300_000 },
      { purchaseId: first, amount: 100_000 },
    ]);
    const nothing = await preview(empty, 1_000);
    const nothingSaved = await pay(empty, 1_000, [{ purchaseId: first, amount: 1_000 }]);

    expect(over.status).toBe(422);
    expect(over.body.detail).toBe('El pago supera el saldo con el proveedor: $ 800.000');
    expect(saved.status).toBe(422);
    expect(saved.body.detail).toBe('El pago supera el saldo con el proveedor: $ 800.000');
    expect(nothing.status).toBe(422);
    expect(nothing.body.detail).toBe('No le debes nada a este proveedor');
    expect(nothingSaved.status).toBe(422);
    expect(nothingSaved.body.detail).toBe('No le debes nada a este proveedor');
    expect(await livePayments(supplierId)).toHaveLength(0);
  });

  it('un pago anterior a la primera cuota no la cubre: la vista previa dice que recorta las últimas, y así queda al guardar', async () => {
    const supplierId = await supplier(`Cuotas ${randomUUID().slice(0, 6)}`);
    const id = await seed({ supplierId, total: 1_200_000, plan: { frequency: 'WEEKLY', installment: 600_000, firstDate: day(7) } });

    const seen = await preview(supplierId, 600_000);
    const saved = await pay(supplierId, 600_000, linesOf(seen.body));
    const detail = await send('get', PURCHASE, owner, { id });

    expect(seen.body.paymentDate).toBe(today);
    expect(seen.body.lines).toEqual([
      expect.objectContaining({ purchaseId: id, amount: 600_000, installmentsPending: 2, installmentsCovered: 0, installmentsLeft: 1 }),
    ]);
    expect(saved.status).toBe(201);
    expect(detail.body.installments).toEqual([expect.objectContaining({ dueDate: day(7), amount: 600_000, pending: 600_000 })]);
  });

  it('con una sola deuda el pago no queda marcado como repartido', async () => {
    const supplierId = await supplier(`Una deuda ${randomUUID().slice(0, 6)}`);
    await seed({ supplierId, total: 300_000 });

    const saved = await pay(supplierId, 100_000, linesOf((await preview(supplierId, 100_000)).body));
    const account = await send('get', ACCOUNT, owner, { id: supplierId });

    expect(saved.status).toBe(201);
    expect(saved.body.allocationId).toBeNull();
    expect(account.body.payments).toEqual([expect.objectContaining({ amount: 100_000, split: false })]);
  });

  it('rechaza fecha futura, medio de crédito, un reparto que no suma el monto y la falta de Idempotency-Key', async () => {
    const { supplierId, first } = await twoDebts();
    const allocation = [{ purchaseId: first, amount: 100_000 }];

    const future = await pay(supplierId, 100_000, allocation, { paymentDate: day(1) });
    const onCredit = await pay(supplierId, 100_000, allocation, { paymentMethodId: credit });
    const mismatch = await pay(supplierId, 150_000, allocation);
    const noKey = await send('post', SPLIT, owner, { id: supplierId, body: { amount: 100_000, paymentMethodId: transfer, allocation }, key: null });

    expect([future.status, onCredit.status, mismatch.status, noKey.status]).toEqual([422, 422, 422, 422]);
    expect(future.body.detail).toBe('La fecha del pago no puede ser futura');
    expect(onCredit.body.detail).toBe('Un pago a proveedor no se hace a crédito');
    expect(mismatch.body.detail).toBe('El reparto no suma el monto del pago');
    expect(await livePayments(supplierId)).toHaveLength(0);
  });

  it('repetir la misma Idempotency-Key no duplica los pagos', async () => {
    const { supplierId } = await twoDebts();
    const seen = linesOf((await preview(supplierId, 600_000)).body);
    const key = randomUUID();

    const firstTry = await pay(supplierId, 600_000, seen, {}, key);
    const retry = await pay(supplierId, 600_000, seen, {}, key);

    expect([firstTry.status, retry.status]).toEqual([201, 201]);
    expect(retry.body).toEqual(firstTry.body);
    expect(await livePayments(supplierId)).toHaveLength(2);
  });

  it('cada pago queda en la Bitácora, la ficha los marca como repartidos y se editan o borran por separado', async () => {
    const { supplierId, first, second } = await twoDebts();
    const seen = linesOf((await preview(supplierId, 600_000)).body);
    const saved = await pay(supplierId, 600_000, seen, { paymentDate: day(-1), notes: 'Abono acordado' });
    const [toFirst, toSecond] = saved.body.payments as [{ id: string }, { id: string }];

    const logs = await db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, metadata: { path: ['event'], equals: 'supplier_payment.created' } },
    });
    const ours = logs.filter((log) => [toFirst.id, toSecond.id].includes(log.targetId ?? ''));
    const account = await send('get', ACCOUNT, owner, { id: supplierId });
    const edited = await send('patch', PAYMENT, owner, { id: first, paymentId: toFirst.id, body: { amount: 400_000 } });
    const removed = await send('delete', PAYMENT, owner, { id: second, paymentId: toSecond.id });

    expect(ours).toHaveLength(2);
    expect(ours.map((log) => (log.newValues as { allocationId?: string }).allocationId)).toEqual([
      saved.body.allocationId,
      saved.body.allocationId,
    ]);
    expect(account.body.payments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: toFirst.id, split: true, amount: 500_000, paymentDate: day(-1), notes: 'Abono acordado' }),
        expect.objectContaining({ id: toSecond.id, split: true, amount: 100_000 }),
      ]),
    );
    expect(edited.status).toBe(200);
    expect(removed.status).toBe(200);
    const deleted = await db.auditLog.findFirst({
      where: { organizationId: alpha.organization.id, targetId: toSecond.id, metadata: { path: ['event'], equals: 'supplier_payment.deleted' } },
    });
    expect((deleted?.oldValues as { allocationId?: string } | null)?.allocationId).toBe(saved.body.allocationId);
    expect([await balanceOf(first), await balanceOf(second)]).toEqual([100_000, 300_000]);
  });

  it('solo el propietario, y solo con los proveedores de su organización', async () => {
    const { supplierId, first } = await twoDebts();
    const allocation = [{ purchaseId: first, amount: 100_000 }];

    const byAdmin = await preview(supplierId, 100_000, admin);
    const adminPay = await send('post', SPLIT, admin, { id: supplierId, body: { amount: 100_000, paymentMethodId: transfer, allocation } });
    const otherOrg = await preview(supplierId, 100_000, betaOwner);
    const otherPay = await send('post', SPLIT, betaOwner, { id: supplierId, body: { amount: 100_000, paymentMethodId: transfer, allocation } });

    expect([byAdmin.status, adminPay.status, otherOrg.status, otherPay.status]).toEqual([403, 403, 404, 404]);
    expect(await livePayments(supplierId)).toHaveLength(0);
  });
});
