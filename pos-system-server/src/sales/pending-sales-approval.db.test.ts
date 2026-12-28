import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const PENDING = '/api/v1/pending-sales';
const ENTRY_REASON = 'Entrada automática por venta sin stock';

describe('ventas por aprobar: aprobar y rechazar', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let cash: string;
  let seller: string;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const product = (name: string, currentStock: number) =>
    db.product.create({
      data: { organizationId: alpha.organization.id, name, costPrice: 1_000, salePrice: 3_000, currentStock },
      select: { id: true, name: true },
    });

  const cashierWithShift = async (label: string) => {
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    const caja = await db.cashRegister.create({
      data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: `Caja ${label}` },
    });
    const res = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(cashier))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return { cashier, shiftId: res.body.id as string };
  };

  const sendSale = async (
    cashier: Member,
    lines: { id: string; quantity: number }[],
    overrides: Record<string, unknown> = {},
  ) => {
    const total = lines.reduce((sum, line) => sum + line.quantity * 3_000, 0);
    const res = await request(app)
      .post(PENDING)
      .set('cookie', await as(cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: seller,
        status: 'PAID',
        items: lines.map((line) => ({ productId: line.id, quantity: line.quantity })),
        payments: [{ paymentMethodId: cash, amount: total }],
        ...overrides,
      });
    if (res.status !== 201) throw new Error(`send ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const decide = async (decision: 'approve' | 'reject', member: Member, id: string, key: string | null = randomUUID()) => {
    const req = request(app)
      .post(`${PENDING}/${id}/${decision}`)
      .set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send();
    assertMatchesContract(contract, res, 'post', `${PENDING}/{id}/${decision}`);
    return res;
  };
  const approve = (member: Member, id: string, key?: string | null) => decide('approve', member, id, key);
  const reject = (member: Member, id: string, key?: string | null) => decide('reject', member, id, key);

  const count = async (member: Member) => {
    const res = await request(app).get(`${PENDING}/count`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', `${PENDING}/count`);
    return res;
  };

  const saleOf = async (member: Member, id: string) => {
    const res = await request(app).get(`/api/v1/sales/${id}`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', '/api/v1/sales/{id}');
    return res;
  };

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;

  const movementsOf = (saleId: string) =>
    db.stockMovement.findMany({
      where: { reference: saleId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { productId: true, type: true, quantity: true, previousStock: true, newStock: true, reason: true, userId: true },
    });

  const expectedCashAfterCounting = async (cashier: Member, shiftId: string) => {
    const res = await request(app)
      .post(`/api/v1/shifts/${shiftId}/count`)
      .set('cookie', await as(cashier))
      .set('idempotency-key', randomUUID())
      .send({ countedCash: 0 });
    if (res.status !== 200) throw new Error(`count ${res.status}: ${res.text}`);
    return res.body.count.expectedCash as number;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-bandeja');
    beta = await fixtures.createTenant('beta-bandeja');
    const organizationId = alpha.organization.id;
    cash = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    seller = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('aprobar', () => {
    it('registra la venta completa en el turno de quien la pidió y crea la entrada solo por lo que falta', async () => {
      const { cashier, shiftId } = await cashierWithShift('alfa-parcial');
      const panela = await product('Panela parcial', 2);
      const arroz = await product('Arroz parcial', 10);
      const id = await sendSale(cashier, [
        { id: panela.id, quantity: 3 },
        { id: arroz.id, quantity: 1 },
      ]);

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id,
        status: 'APPROVED',
        saleId: expect.any(String),
        resolvedBy: { id: alpha.owner.id, name: alpha.owner.name },
        resolvedAt: expect.any(String),
        shortages: [],
      });
      const saleId = res.body.saleId as string;
      const sale = await saleOf(alpha.owner, saleId);
      expect(sale.body).toMatchObject({
        saleNumber: expect.any(String),
        status: 'PAID',
        total: 12_000,
        balance: 0,
        approvedWithoutStock: true,
        createdBy: { id: cashier.id },
      });
      expect(sale.body.payments).toMatchObject([{ amount: 12_000 }]);
      expect(await db.sale.findUniqueOrThrow({ where: { id: saleId }, select: { shiftId: true } })).toEqual({ shiftId });
      expect(await stockOf(panela.id)).toBe(0);
      expect(await stockOf(arroz.id)).toBe(9);
      const movements = await movementsOf(saleId);
      expect(movements.filter((movement) => movement.type === 'IN')).toEqual([
        {
          productId: panela.id,
          type: 'IN',
          quantity: 1,
          previousStock: 2,
          newStock: 3,
          reason: ENTRY_REASON,
          userId: alpha.owner.id,
        },
      ]);
      expect(movements.filter((movement) => movement.type === 'OUT')).toHaveLength(2);
      expect(await expectedCashAfterCounting(cashier, shiftId)).toBe(112_000);
    });

    it('con faltante total, la entrada es por todas las unidades', async () => {
      const { cashier } = await cashierWithShift('alfa-total');
      const sal = await product('Sal total', 0);
      const id = await sendSale(cashier, [{ id: sal.id, quantity: 4 }]);

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(200);
      expect(await stockOf(sal.id)).toBe(0);
      expect(await movementsOf(res.body.saleId)).toMatchObject([
        { type: 'IN', quantity: 4, previousStock: 0, newStock: 4, reason: ENTRY_REASON },
        { type: 'OUT', quantity: 4, previousStock: 4, newStock: 0 },
      ]);
    });

    it('si al aprobar el stock ya alcanza, no crea ninguna entrada', async () => {
      const { cashier } = await cashierWithShift('alfa-alcanza-ya');
      const cafe = await product('Café repuesto', 1);
      const id = await sendSale(cashier, [{ id: cafe.id, quantity: 3 }]);
      await db.product.update({ where: { id: cafe.id }, data: { currentStock: 8 } });

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(200);
      expect(await stockOf(cafe.id)).toBe(5);
      expect(await movementsOf(res.body.saleId)).toMatchObject([{ type: 'OUT', quantity: 3 }]);
      expect((await saleOf(alpha.owner, res.body.saleId)).body.approvedWithoutStock).toBe(true);
    });

    it('un producto en dos líneas recibe una sola entrada por la suma que falta', async () => {
      const { cashier } = await cashierWithShift('alfa-dos-lineas');
      const azucar = await product('Azúcar repetida', 1);
      const id = await sendSale(cashier, [
        { id: azucar.id, quantity: 2 },
        { id: azucar.id, quantity: 3 },
      ]);

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(200);
      expect(await stockOf(azucar.id)).toBe(0);
      expect((await movementsOf(res.body.saleId)).filter((movement) => movement.type === 'IN')).toMatchObject([
        { quantity: 4 },
      ]);
    });

    it('una venta a crédito queda con su saldo y su vencimiento', async () => {
      const { cashier } = await cashierWithShift('alfa-credito-aprobado');
      const aceite = await product('Aceite fiado', 0);
      const customer = await db.customer.create({
        data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Pérez' },
      });
      const id = await sendSale(cashier, [{ id: aceite.id, quantity: 2 }], {
        status: 'CREDIT',
        customerId: customer.id,
        dueDate: '2027-01-15',
        payments: [{ paymentMethodId: cash, amount: 1_000 }],
      });

      const res = await approve(alpha.owner, id);

      expect((await saleOf(alpha.owner, res.body.saleId)).body).toMatchObject({
        status: 'CREDIT',
        dueDate: '2027-01-15',
        total: 6_000,
        balance: 5_000,
      });
    });

    it('una venta a crédito sin cliente que ya esperaba se aprueba como siempre', async () => {
      const { cashier } = await cashierWithShift('alfa-credito-vieja');
      const sal = await product('Sal vieja', 0);
      const customer = await db.customer.create({
        data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Pérez' },
      });
      const id = await sendSale(cashier, [{ id: sal.id, quantity: 2 }], {
        status: 'CREDIT',
        customerId: customer.id,
        dueDate: '2027-01-15',
        payments: [],
      });
      await db.pendingSale.update({ where: { id }, data: { customerId: null } });

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(200);
      expect((await saleOf(alpha.owner, res.body.saleId)).body).toMatchObject({
        status: 'CREDIT',
        customer: null,
        total: 6_000,
        balance: 6_000,
      });
    });

    it.each([
      ['CLOSING', 'No se puede aprobar: el turno de quien la pidió está en cierre'],
      ['CLOSED', 'No se puede aprobar: el turno de quien la pidió ya se cerró'],
    ] as const)('con el turno %s responde 409 y no registra nada', async (state, message) => {
      const { cashier, shiftId } = await cashierWithShift(`alfa-turno-${state.toLowerCase()}`);
      const harina = await product(`Harina ${state}`, 0);
      const id = await sendSale(cashier, [{ id: harina.id, quantity: 1 }]);
      await expectedCashAfterCounting(cashier, shiftId);
      if (state === 'CLOSED') {
        const closed = await request(app)
          .post(`/api/v1/shifts/${shiftId}/close`)
          .set('cookie', await as(cashier))
          .set('idempotency-key', randomUUID())
          .send({ note: 'Cierre de prueba' });
        if (closed.status !== 200) throw new Error(`close ${closed.status}: ${closed.text}`);
        await db.pendingSale.update({
          where: { id },
          data: { status: 'PENDING', reason: null, resolvedById: null, resolvedAt: null },
        });
      }

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(message);
      expect(await db.sale.count({ where: { shiftId } })).toBe(0);
      expect(await stockOf(harina.id)).toBe(0);
      expect(await db.stockMovement.count({ where: { productId: harina.id } })).toBe(0);
    });

    it('un producto borrado mientras esperaba impide aprobar (409)', async () => {
      const { cashier, shiftId } = await cashierWithShift('alfa-borrado');
      const viejo = await product('Producto borrado', 0);
      const id = await sendSale(cashier, [{ id: viejo.id, quantity: 1 }]);
      await db.product.update({ where: { id: viejo.id }, data: { isDeleted: true, deletedAt: new Date() } });

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Un producto de esta venta ya no existe: recházala');
      expect(await db.sale.count({ where: { shiftId } })).toBe(0);
    });

    it('un cliente desactivado mientras esperaba impide aprobar (409), pero la venta se puede rechazar', async () => {
      const { cashier, shiftId } = await cashierWithShift('alfa-cliente-desactivado');
      const panela = await product('Panela', 0);
      const customer = await db.customer.create({
        data: { organizationId: alpha.organization.id, firstName: 'Luz', lastName: 'Mora' },
      });
      const id = await sendSale(cashier, [{ id: panela.id, quantity: 1 }], { customerId: customer.id });
      await db.customer.update({ where: { id: customer.id }, data: { isActive: false } });

      const res = await approve(alpha.owner, id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('El cliente está desactivado: no se le puede vender');
      expect(await db.sale.count({ where: { shiftId } })).toBe(0);
      expect(await stockOf(panela.id)).toBe(0);
      expect((await reject(alpha.owner, id)).body).toMatchObject({ status: 'REJECTED' });
    });
  });

  describe('aprobar o rechazar dos veces no duplica', () => {
    it('la misma clave repite la respuesta; otra clave responde 409', async () => {
      const { cashier, shiftId } = await cashierWithShift('alfa-doble');
      const leche = await product('Leche doble', 0);
      const id = await sendSale(cashier, [{ id: leche.id, quantity: 2 }]);
      const key = randomUUID();

      const first = await approve(alpha.owner, id, key);
      const replay = await approve(alpha.owner, id, key);
      expect(replay.body).toEqual(first.body);

      const again = await approve(alpha.owner, id);
      expect(again.status).toBe(409);
      expect(again.body.detail).toBe('Esta venta ya fue aprobada');
      expect((await reject(alpha.owner, id)).status).toBe(409);
      expect(await db.sale.count({ where: { shiftId } })).toBe(1);
      expect(await db.stockMovement.count({ where: { productId: leche.id, type: 'IN' } })).toBe(1);
    });

    it('dos aprobaciones a la vez registran una sola venta', async () => {
      const { cashier, shiftId } = await cashierWithShift('alfa-a-la-vez');
      const queso = await product('Queso simultáneo', 0);
      const id = await sendSale(cashier, [{ id: queso.id, quantity: 1 }]);
      await as(alpha.owner);

      const results = await Promise.all([approve(alpha.owner, id), approve(alpha.owner, id)]);

      expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
      expect(await db.sale.count({ where: { shiftId } })).toBe(1);
    });

    it('sin Idempotency-Key es 422', async () => {
      const { cashier } = await cashierWithShift('alfa-sin-clave');
      const pan = await product('Pan sin clave', 0);
      const id = await sendSale(cashier, [{ id: pan.id, quantity: 1 }]);
      expect((await approve(alpha.owner, id, null)).status).toBe(422);
      expect((await reject(alpha.owner, id, null)).status).toBe(422);
    });
  });

  describe('rechazar', () => {
    it('no registra nada y quien la pidió la ve rechazada', async () => {
      const { cashier, shiftId } = await cashierWithShift('alfa-rechazo');
      const atun = await product('Atún rechazado', 1);
      const id = await sendSale(cashier, [{ id: atun.id, quantity: 2 }]);

      const res = await reject(alpha.owner, id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: 'REJECTED',
        saleId: null,
        resolvedBy: { id: alpha.owner.id },
        resolvedAt: expect.any(String),
      });
      const mine = await request(app).get(`${PENDING}/${id}`).set('cookie', await as(cashier));
      expect(mine.body.status).toBe('REJECTED');
      expect(await db.sale.count({ where: { shiftId } })).toBe(0);
      expect(await stockOf(atun.id)).toBe(1);

      const again = await reject(alpha.owner, id);
      expect(again.status).toBe(409);
      expect(again.body.detail).toBe('Esta venta ya fue rechazada por el propietario');
      expect((await approve(alpha.owner, id)).status).toBe(409);
    });
  });

  describe('auditoría', () => {
    it('guarda quién aprobó y quién rechazó, y cuándo', async () => {
      const { cashier } = await cashierWithShift('alfa-auditada');
      const maiz = await product('Maíz auditado', 0);
      const approved = await sendSale(cashier, [{ id: maiz.id, quantity: 1 }]);
      const rejected = await sendSale(cashier, [{ id: maiz.id, quantity: 1 }]);
      await approve(alpha.owner, approved);
      await reject(alpha.owner, rejected);

      const eventsOf = async (targetId: string) =>
        (await db.auditLog.findMany({ where: { targetId, actorUserId: alpha.owner.id } })).map((entry) => ({
          metadata: entry.metadata,
          when: entry.createdAt instanceof Date,
        }));
      expect(await eventsOf(approved)).toEqual([{ metadata: { event: 'sale.approval_approved', channel: 'APP' }, when: true }]);
      expect(await eventsOf(rejected)).toEqual([{ metadata: { event: 'sale.approval_rejected', channel: 'APP' }, when: true }]);
    });
  });

  describe('contar', () => {
    it('cuenta las pendientes de la organización', async () => {
      const { cashier } = await cashierWithShift('alfa-contador');
      const yuca = await product('Yuca contada', 0);
      const before = (await count(alpha.owner)).body.pending as number;
      const first = await sendSale(cashier, [{ id: yuca.id, quantity: 1 }]);
      await sendSale(cashier, [{ id: yuca.id, quantity: 1 }]);
      expect((await count(alpha.owner)).body).toEqual({ pending: before + 2 });

      await reject(alpha.owner, first);
      expect((await count(alpha.owner)).body).toEqual({ pending: before + 1 });
      expect((await count(beta.owner)).body).toEqual({ pending: 0 });
    });
  });

  describe('solo el propietario', () => {
    it('el administrador recibe 403 al aprobar, rechazar y contar', async () => {
      const { cashier } = await cashierWithShift('alfa-sin-permiso');
      const papa = await product('Papa sin permiso', 0);
      const id = await sendSale(cashier, [{ id: papa.id, quantity: 1 }]);

      for (const res of [await approve(cashier, id), await reject(cashier, id), await count(cashier)]) {
        expect(res.status).toBe(403);
        expect(res.body.detail).toBe('Solo el propietario decide sobre las ventas por aprobar');
      }
    });

    it('el propietario de otra organización no la aprueba ni la rechaza (404)', async () => {
      const { cashier } = await cashierWithShift('alfa-ajena');
      const mango = await product('Mango ajeno', 0);
      const id = await sendSale(cashier, [{ id: mango.id, quantity: 1 }]);

      expect((await approve(beta.owner, id)).status).toBe(404);
      expect((await reject(beta.owner, id)).status).toBe(404);
      const mine = await request(app).get(`${PENDING}/${id}`).set('cookie', await as(cashier));
      expect(mine.body.status).toBe('PENDING');
    });
  });

  it('una venta normal no queda marcada Aprobada sin stock', async () => {
    const { cashier } = await cashierWithShift('alfa-normal');
    const lenteja = await product('Lenteja normal', 5);
    const res = await request(app)
      .post('/api/v1/sales')
      .set('cookie', await as(cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: seller,
        status: 'PAID',
        items: [{ productId: lenteja.id, quantity: 1 }],
        payments: [{ paymentMethodId: cash, amount: 3_000 }],
      });
    expect(res.body.approvedWithoutStock).toBe(false);
    const list = await request(app).get('/api/v1/sales?limit=100').set('cookie', await as(cashier));
    expect(list.body.data.find((sale: { id: string }) => sale.id === res.body.id).approvedWithoutStock).toBe(false);
  });
});
