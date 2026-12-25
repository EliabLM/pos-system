import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const SUMMARY = '/api/v1/accounts-payable';
const SUPPLIERS = '/api/v1/accounts-payable/suppliers';
const ACCOUNT = '/api/v1/suppliers/{id}/accounts-payable';
const PAYMENTS = '/api/v1/purchases/{id}/payments';

describe('cuentas por pagar por HTTP', () => {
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
  let betaTransfer: string;
  const suppliers: Record<string, string> = {};
  const purchases: Record<string, string> = {};
  const today = businessDayKey(new Date());
  const day = (offset: number) => addDaysToBusinessDay(today, offset);
  const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
  let counter = 0;
  let nits = 0;

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { id = '', body, query }: { id?: string; body?: object; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    if (method === 'post') pending = pending.set('idempotency-key', randomUUID());
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  interface Debt {
    supplierId: string;
    total: number;
    payments?: { amount: number; date: string; deleted?: boolean }[];
    discounts?: { amount: number; reason: string; deleted?: boolean }[];
    plan?: { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string };
    status?: 'PENDING' | 'RECEIVED' | 'CANCELLED';
    tracked?: boolean;
    deleted?: boolean;
    kind?: 'PURCHASE' | 'OPENING_BALANCE';
    organizationId?: string;
    methodId?: string;
    createdById?: string;
  }

  const seed = async (debt: Debt): Promise<string> => {
    const organizationId = debt.organizationId ?? alpha.organization.id;
    counter += 1;
    const purchase = await db.purchase.create({
      data: {
        organizationId,
        supplierId: debt.supplierId,
        purchaseNumber: `${debt.kind === 'OPENING_BALANCE' ? 'SALDO' : 'COMP'}-T${counter}`,
        total: debt.total,
        status: debt.status ?? 'RECEIVED',
        kind: debt.kind ?? 'PURCHASE',
        paymentsTracked: debt.tracked ?? true,
        isDeleted: debt.deleted ?? false,
        planFrequency: debt.plan?.frequency ?? null,
        planInstallment: debt.plan?.installment ?? null,
        planFirstDate: debt.plan ? asDate(debt.plan.firstDate) : null,
        receivedDate: (debt.status ?? 'RECEIVED') === 'RECEIVED' ? new Date() : null,
      },
    });
    for (const payment of debt.payments ?? []) {
      await db.supplierPayment.create({
        data: {
          organizationId,
          supplierId: debt.supplierId,
          purchaseId: purchase.id,
          paymentDate: asDate(payment.date),
          amount: payment.amount,
          paymentMethodId: debt.methodId ?? transfer,
          createdById: debt.createdById ?? alpha.owner.id,
          isDeleted: payment.deleted ?? false,
        },
      });
    }
    for (const discount of debt.discounts ?? []) {
      await db.supplierDiscount.create({
        data: {
          organizationId,
          supplierId: debt.supplierId,
          purchaseId: purchase.id,
          discountDate: asDate(today),
          amount: discount.amount,
          reason: discount.reason,
          createdById: debt.createdById ?? alpha.owner.id,
          isDeleted: discount.deleted ?? false,
        },
      });
    }
    return purchase.id;
  };

  const supplier = async (name: string, isActive = true, organizationId = alpha.organization.id) =>
    (await db.supplier.create({ data: { organizationId, name, taxId: `NIT-${++nits}`, isActive } })).id;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('cxp-alfa');
    beta = await fixtures.createTenant('cxp-beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    transfer = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Transferencia', type: 'TRANSFER' } })).id;
    betaTransfer = (await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Transferencia', type: 'TRANSFER' } })).id;

    suppliers.sabana = await supplier('Distribuidora La Sabana');
    suppliers.lacteos = await supplier('Lácteos Pradera Verde');
    suppliers.granja = await supplier('Granja Alta');
    suppliers.empaques = await supplier('Empaques del Valle', false);
    suppliers.hoy = await supplier('Vence hoy');
    suppliers.dia7 = await supplier('Vence en 7 días');
    suppliers.dia8 = await supplier('Vence en 8 días');
    suppliers.sinNada = await supplier('Todo pagado');
    const betaSupplier = await supplier('Proveedor de Beta', true, beta.organization.id);

    purchases.sabana = await seed({
      supplierId: suppliers.sabana!,
      total: 3_400_000,
      payments: [{ amount: 1_000_000, date: day(-12) }],
      plan: { frequency: 'WEEKLY', installment: 600_000, firstDate: day(-5) },
    });
    purchases.sabanaOpening = await seed({ supplierId: suppliers.sabana!, total: 450_000, kind: 'OPENING_BALANCE' });
    purchases.sabanaPending = await seed({
      supplierId: suppliers.sabana!,
      total: 511_200,
      status: 'PENDING',
      payments: [{ amount: 200_000, date: day(-2) }],
    });
    purchases.sabanaNoData = await seed({ supplierId: suppliers.sabana!, total: 865_000, tracked: false });
    purchases.sabanaPaid = await seed({
      supplierId: suppliers.sabana!,
      total: 720_000,
      payments: [{ amount: 720_000, date: day(-20) }],
    });
    await seed({ supplierId: suppliers.sabana!, total: 999_000, deleted: true });
    await seed({ supplierId: suppliers.sabana!, total: 333_000, status: 'CANCELLED' });
    await seed({ supplierId: suppliers.lacteos!, total: 280_000, plan: { frequency: 'ONCE', installment: null, firstDate: day(-4) } });
    purchases.granja = await seed({
      supplierId: suppliers.granja!,
      total: 1_000_000,
      payments: [{ amount: 100_000, date: day(-9), deleted: true }],
      plan: { frequency: 'WEEKLY', installment: 500_000, firstDate: day(6) },
    });
    await seed({
      supplierId: suppliers.empaques!,
      total: 640_000,
      payments: [{ amount: 240_000, date: day(-30) }],
      discounts: [
        { amount: 50_000, reason: 'Dos cajas golpeadas' },
        { amount: 999_000, reason: 'Borrada', deleted: true },
      ],
    });
    await seed({ supplierId: suppliers.hoy!, total: 30_000, plan: { frequency: 'ONCE', installment: null, firstDate: day(0) } });
    await seed({ supplierId: suppliers.dia7!, total: 70_000, plan: { frequency: 'ONCE', installment: null, firstDate: day(7) } });
    await seed({ supplierId: suppliers.dia8!, total: 90_000, plan: { frequency: 'ONCE', installment: null, firstDate: day(8) } });
    await seed({ supplierId: suppliers.sinNada!, total: 50_000, payments: [{ amount: 50_000, date: today }] });
    await seed({
      supplierId: betaSupplier,
      total: 7_777_000,
      organizationId: beta.organization.id,
      methodId: betaTransfer,
      createdById: beta.owner.id,
      plan: { frequency: 'ONCE', installment: null, firstDate: day(-1) },
    });
  });

  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.supplierDiscount.deleteMany({ where: { organizationId } });
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await db.paymentMethod.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  describe('GET /accounts-payable', () => {
    it('suma los saldos de todos los proveedores, también el desactivado, sin pendientes ni sin datos de pago', async () => {
      const res = await send('get', SUMMARY, owner);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        total: 2_400_000 + 450_000 + 280_000 + 1_000_000 + 350_000 + 30_000 + 70_000 + 90_000,
        overdue: 600_000 + 280_000,
        overdueSuppliers: 2,
        suppliers: 7,
        upcoming: { amount: 600_000 + 500_000 + 30_000 + 70_000, count: 4, from: today, to: day(7) },
      });
    });

    it('los próximos 7 días cuentan desde hoy hasta el séptimo día, sin lo vencido', async () => {
      const { body } = await send('get', SUMMARY, owner);

      expect(body.upcoming.from).toBe(today);
      expect(body.upcoming.to).toBe(day(7));
      expect(body.upcoming.amount).toBe(1_200_000);
      expect(body.overdue).toBe(880_000);
    });

    it('otra organización no ve estas cifras y el propietario de Beta ve solo las suyas', async () => {
      const res = await send('get', SUMMARY, betaOwner);

      expect(res.body).toMatchObject({ total: 7_777_000, overdue: 7_777_000, overdueSuppliers: 1, suppliers: 1 });
      expect(res.body.upcoming.amount).toBe(0);
      expect(res.body.upcoming.count).toBe(0);
    });

    it('un administrador recibe 403', async () => {
      expect((await send('get', SUMMARY, admin)).status).toBe(403);
      expect((await send('get', SUPPLIERS, admin)).status).toBe(403);
      expect((await send('get', ACCOUNT, admin, { id: suppliers.sabana! })).status).toBe(403);
    });

    it('sin sesión recibe 401', async () => {
      const res = await request(app).get(SUMMARY);

      expect(res.status).toBe(401);
    });
  });

  describe('GET /accounts-payable/suppliers', () => {
    const ordered = [
      ['Distribuidora La Sabana', 2_850_000, 600_000],
      ['Lácteos Pradera Verde', 280_000, 280_000],
      ['Granja Alta', 1_000_000, 0],
      ['Empaques del Valle', 350_000, 0],
      ['Vence en 8 días', 90_000, 0],
      ['Vence en 7 días', 70_000, 0],
      ['Vence hoy', 30_000, 0],
    ];

    it('lista los proveedores con saldo, primero los que tienen algo vencido, con su próxima fecha', async () => {
      const res = await send('get', SUPPLIERS, owner);

      expect(res.status).toBe(200);
      expect(res.body.pageInfo.nextCursor).toBeNull();
      expect(res.body.data.map((row: { supplier: { name: string }; balance: number; overdue: number }) => [row.supplier.name, row.balance, row.overdue])).toEqual(ordered);
      expect(res.body.data[0]).toEqual({
        supplier: { id: suppliers.sabana, name: 'Distribuidora La Sabana', taxId: 'NIT-1', isActive: true },
        balance: 2_850_000,
        overdue: 600_000,
        next: { dueDate: day(2), amount: 600_000 },
      });
      expect(res.body.data[1].next).toBeNull();
      expect(res.body.data[2].next).toEqual({ dueDate: day(6), amount: 500_000 });
      expect(res.body.data[3]).toMatchObject({ supplier: { isActive: false }, next: null });
    });

    it('por páginas da las mismas filas y la misma suma que el resumen', async () => {
      const seen: [string, number][] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const res = await send('get', SUPPLIERS, owner, { query: { limit: 3, ...(cursor ? { cursor } : {}) } });
        expect(res.status).toBe(200);
        for (const row of res.body.data) seen.push([row.supplier.name, row.balance]);
        cursor = res.body.pageInfo.nextCursor ?? undefined;
        pages += 1;
      } while (cursor);

      expect(pages).toBe(3);
      expect(seen).toEqual(ordered.map(([name, balance]) => [name, balance]));
      expect(seen.reduce((sum, [, balance]) => sum + balance, 0)).toBe((await send('get', SUMMARY, owner)).body.total);
    });

    it('un cursor que no es válido responde 422', async () => {
      const res = await send('get', SUPPLIERS, owner, { query: { cursor: 'no-es-un-cursor' } });

      expect(res.status).toBe(422);
    });
  });

  describe('GET /suppliers/{id}/accounts-payable', () => {
    it('trae su saldo, lo que se le debe con su plan, las compras que no suman y sus pagos', async () => {
      const res = await send('get', ACCOUNT, owner, { id: suppliers.sabana! });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        supplier: { id: suppliers.sabana, name: 'Distribuidora La Sabana', isActive: true },
        balance: 2_850_000,
        overdue: 600_000,
        next: { dueDate: day(2), amount: 600_000 },
      });
      expect(
        res.body.debts.map((debt: { id: string; kind: string; total: number; paid: number; balance: number; overdue: number }) => [
          debt.id,
          debt.kind,
          debt.total,
          debt.paid,
          debt.balance,
          debt.overdue,
        ]),
      ).toEqual([
        [purchases.sabana, 'PURCHASE', 3_400_000, 1_000_000, 2_400_000, 600_000],
        [purchases.sabanaOpening, 'OPENING_BALANCE', 450_000, 0, 450_000, 0],
      ]);
      expect(res.body.debts[0].plan).toEqual({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: day(-5) });
      expect(res.body.debts[0].nextInstallment).toEqual({ dueDate: day(2), amount: 600_000 });
      expect(res.body.debts[1]).toMatchObject({ plan: null, nextInstallment: null, balanceDate: expect.any(String) });
      expect(
        res.body.others.map((other: { id: string; paymentStatus: string | null; paid: number }) => [other.id, other.paymentStatus, other.paid]),
      ).toEqual(
        expect.arrayContaining([
          [purchases.sabanaPending, null, 200_000],
          [purchases.sabanaNoData, 'NO_PAYMENT_DATA', 0],
          [purchases.sabanaPaid, 'PAID', 720_000],
        ]),
      );
      expect(res.body.others).toHaveLength(3);
      expect(res.body.payments.map((payment: { amount: number; advance: boolean }) => [payment.amount, payment.advance])).toEqual([
        [200_000, true],
        [1_000_000, false],
        [720_000, false],
      ]);
    });

    it('un proveedor desactivado muestra su saldo', async () => {
      const res = await send('get', ACCOUNT, owner, { id: suppliers.empaques! });

      expect(res.body).toMatchObject({ supplier: { isActive: false }, balance: 350_000, overdue: 0, next: null });
      expect(res.body.debts).toHaveLength(1);
      expect(res.body.debts[0]).toMatchObject({ total: 640_000, paid: 240_000, discounted: 50_000, balance: 350_000 });
      expect(res.body.discounts).toEqual([
        expect.objectContaining({ amount: 50_000, reason: 'Dos cajas golpeadas', discountDate: today }),
      ]);
    });

    it('un proveedor sin saldo responde en cero', async () => {
      const res = await send('get', ACCOUNT, owner, { id: suppliers.sinNada! });

      expect(res.body).toMatchObject({ balance: 0, overdue: 0, next: null, debts: [] });
      expect(res.body.others).toHaveLength(1);
    });

    it('un proveedor de otra organización o que no existe responde 404', async () => {
      expect((await send('get', ACCOUNT, betaOwner, { id: suppliers.sabana! })).status).toBe(404);
      expect((await send('get', ACCOUNT, owner, { id: randomUUID() })).status).toBe(404);
    });

    it('pagar la cuota vencida baja el saldo y deja el resumen en lo que falta', async () => {
      const before = (await send('get', SUMMARY, owner)).body;

      const paid = await send('post', PAYMENTS, owner, {
        id: purchases.sabana!,
        body: { paymentDate: today, amount: 600_000, paymentMethodId: transfer },
      });
      const after = (await send('get', SUMMARY, owner)).body;
      const account = (await send('get', ACCOUNT, owner, { id: suppliers.sabana! })).body;

      expect(paid.status).toBe(201);
      expect(after.total).toBe(before.total - 600_000);
      expect(after.overdue).toBe(before.overdue - 600_000);
      expect(after.overdueSuppliers).toBe(1);
      expect(account).toMatchObject({ balance: 2_250_000, overdue: 0 });
      expect(account.payments[0]).toMatchObject({ amount: 600_000, advance: false, paymentDate: today });
    });
  });
});
