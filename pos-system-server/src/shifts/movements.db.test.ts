import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SHIFTS = '/api/v1/shifts';
const MOVEMENTS = '/api/v1/shifts/{id}/movements';

describe('turnos: ingresos y retiros', () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  /** A new administrator of `tenant` with its own open shift, in its own caja. */
  const cashierWithShift = async (tenant: Tenant, label: string, base = 100_000) => {
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: tenant.store.id },
    });
    return { cashier, shiftId: await openShift(tenant, cashier, label, base) };
  };

  const openShift = async (tenant: Tenant, member: Member, label: string, base: number) => {
    const caja = await db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name: `Caja ${label}` },
    });
    const res = await request(app)
      .post(SHIFTS)
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const record = async (member: Member, shiftId: string, body: unknown, key: string | null = randomUUID()) => {
    const req = request(app).post(`${SHIFTS}/${shiftId}/movements`).set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send(body as object);
    assertMatchesContract(contract, res, 'post', MOVEMENTS);
    return res;
  };

  const withdrawal = (amount: number, reason = 'Llevar a la caja fuerte') => ({ type: 'WITHDRAWAL', amount, reason });
  const deposit = (amount: number, reason = 'Cambio que trae el propietario') => ({ type: 'DEPOSIT', amount, reason });
  const movementsOf = (shiftId: string) => db.cashMovement.count({ where: { shiftId } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-movimientos');
    beta = await fixtures.createTenant('beta-movimientos');
  });
  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.salePayment.deleteMany({ where: { organizationId } });
    await db.sale.deleteMany({ where: { organizationId } });
    await db.cashMovement.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  describe('POST /api/v1/shifts/{id}/movements', () => {
    it('el responsable registra un retiro y un ingreso en su turno', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-registra');

      const out = await record(cashier, shiftId, withdrawal(30_000.5, '  Llevar a la caja fuerte  '));
      const into = await record(cashier, shiftId, deposit(5_000));

      expect(out.status).toBe(201);
      expect(out.body).toEqual({
        id: expect.any(String),
        shiftId,
        type: 'WITHDRAWAL',
        amount: 30_000.5,
        reason: 'Llevar a la caja fuerte',
        createdAt: expect.any(String),
        createdBy: { id: cashier.id, name: cashier.name },
      });
      expect(into.body).toMatchObject({ type: 'DEPOSIT', amount: 5_000 });
      expect(await movementsOf(shiftId)).toBe(2);
    });

    it('un retiro que deja el efectivo esperado en negativo se rechaza, sin revelar el esperado', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-negativo', 1_000);

      const tooMuch = await record(cashier, shiftId, withdrawal(1_000.01));
      expect(tooMuch.status).toBe(422);
      expect(tooMuch.body.detail).toBe('El retiro supera el efectivo esperado del turno: dejaría la caja en negativo');
      expect(await movementsOf(shiftId)).toBe(0);

      // An ingreso raises what can be taken out.
      expect((await record(cashier, shiftId, deposit(500))).status).toBe(201);
      expect((await record(cashier, shiftId, withdrawal(1_500))).status).toBe(201);
      expect((await record(cashier, shiftId, withdrawal(0.01))).status).toBe(422);
      expect(await movementsOf(shiftId)).toBe(2);
    });

    it('de dos retiros a la vez que juntos dejarían la caja en negativo solo pasa uno', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-carrera-retiros', 1_000);

      const results = await Promise.all([record(cashier, shiftId, withdrawal(600)), record(cashier, shiftId, withdrawal(600))]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      expect(await movementsOf(shiftId)).toBe(1);
    });

    it('exige monto mayor que cero, motivo y un tipo de retiro o ingreso', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-valida');

      for (const [body, field] of [
        [deposit(0), 'amount'],
        [deposit(-5), 'amount'],
        [{ type: 'DEPOSIT', reason: 'Sin monto' }, 'amount'],
        [deposit(100, '   '), 'reason'],
        [{ type: 'DEPOSIT', amount: 100 }, 'reason'],
        [{ type: 'REFUND', amount: 100, reason: 'Devolución a mano' }, 'type'],
      ] as const) {
        const res = await record(cashier, shiftId, body);
        expect(res.status).toBe(422);
        expect(res.body.errors.map((error: { field: string }) => error.field)).toEqual([field]);
      }
      // Positive, but nothing once rounded to cents.
      const dust = await record(cashier, shiftId, deposit(0.001));
      expect(dust.status).toBe(422);
      expect(dust.body.detail).toBe('El monto debe ser mayor que cero');
      expect(await movementsOf(shiftId)).toBe(0);
    });

    it('nadie más registra en un turno ajeno: ni otro administrador ni el propietario', async () => {
      const { shiftId } = await cashierWithShift(alpha, 'alfa-titular');

      for (const intruder of [alpha.admin, alpha.owner]) {
        const res = await record(intruder, shiftId, deposit(100));
        expect(res.status).toBe(403);
        expect(res.body.detail).toBe('Solo el responsable del turno puede registrar retiros e ingresos');
      }
      expect(await movementsOf(shiftId)).toBe(0);
    });

    it('el propietario registra en su propio turno', async () => {
      const shiftId = await openShift(alpha, alpha.owner, 'del propietario', 0);

      expect((await record(alpha.owner, shiftId, deposit(2_000))).status).toBe(201);
    });

    it('otra organización no ve el turno: 404 y nada se guarda', async () => {
      const { shiftId } = await cashierWithShift(alpha, 'alfa-ajena');

      for (const stranger of [beta.owner, beta.admin]) {
        const res = await record(stranger, shiftId, deposit(100));
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Turno no encontrado');
      }
      expect(await movementsOf(shiftId)).toBe(0);
    });

    it('un turno cerrado no admite movimientos: 409', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-cerrado', 0);
      await db.cashShift.update({
        where: { id: shiftId },
        data: { status: 'CLOSED', closedAt: new Date(), closedById: cashier.id, countedCash: 0, expectedCash: 0, difference: 0 },
      });

      const res = await record(cashier, shiftId, deposit(100));

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('El turno ya está cerrado');
      expect(await movementsOf(shiftId)).toBe(0);
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).post(`${SHIFTS}/${randomUUID()}/movements`).send(deposit(1));

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'post', MOVEMENTS);
    });

    it('no hay forma de editar ni borrar un movimiento', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-inmutable');
      const saved = await record(cashier, shiftId, deposit(100));
      const cookie = await as(cashier);

      for (const path of [`${SHIFTS}/${shiftId}/movements`, `${SHIFTS}/${shiftId}/movements/${saved.body.id}`]) {
        for (const method of ['put', 'patch', 'delete'] as const) {
          expect((await request(app)[method](path).set('cookie', cookie).send(deposit(1))).status).toBe(404);
        }
      }
      expect(Object.keys(contract.paths[MOVEMENTS] ?? {})).toEqual(['post']);
      expect(await db.cashMovement.findMany({ where: { shiftId }, select: { amount: true } })).toHaveLength(1);
    });
  });

  it('un campo desconocido responde 422 y no registra el movimiento', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-campo-de-mas');

    const res = await record(cashier, shiftId, { ...withdrawal(1_000), zzz: 1 });

    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    expect(await movementsOf(shiftId)).toBe(0);
  });

  describe('Idempotency-Key al registrar un movimiento', () => {
    it('es obligatoria', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-sin-clave');

      const res = await record(cashier, shiftId, deposit(100), null);

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([{ field: 'Idempotency-Key', message: expect.any(String) }]);
      expect(await movementsOf(shiftId)).toBe(0);
    });

    it('la misma clave y el mismo cuerpo registran un solo movimiento y repiten la respuesta', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-reintento-retiro');
      const key = randomUUID();

      const first = await record(cashier, shiftId, withdrawal(1_000), key);
      const retry = await record(cashier, shiftId, withdrawal(1_000), key);
      const simultaneous = await Promise.all([record(cashier, shiftId, withdrawal(1_000), key), record(cashier, shiftId, withdrawal(1_000), key)]);

      expect(first.status).toBe(201);
      for (const res of [retry, ...simultaneous]) {
        expect(res.status).toBe(201);
        expect(res.body).toEqual(first.body);
      }
      expect(await movementsOf(shiftId)).toBe(1);
    });

    it('la misma clave con otro cuerpo, o en otro turno, responde 422', async () => {
      const mine = await cashierWithShift(alpha, 'alfa-otro-monto');
      const key = randomUUID();
      expect((await record(mine.cashier, mine.shiftId, deposit(100), key)).status).toBe(201);

      const otherBody = await record(mine.cashier, mine.shiftId, deposit(200), key);
      const otherShift = await record(mine.cashier, randomUUID(), deposit(100), key);

      for (const res of [otherBody, otherShift]) {
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe('Esta Idempotency-Key ya se usó con otra petición');
      }
      expect(await movementsOf(mine.shiftId)).toBe(1);
    });
  });

  describe('GET /api/v1/shifts/current/summary', () => {
    const SUMMARY = '/api/v1/shifts/current/summary';
    const summary = async (member: Member) => {
      const res = await request(app).get(SUMMARY).set('cookie', await as(member));
      assertMatchesContract(contract, res, 'get', SUMMARY);
      return res;
    };

    /** A sale of the shift paid in cash, written as superuser: selling is still of the web. */
    const sale = async (shiftId: string, cashier: Member, status: 'PAID' | 'CANCELLED', total: number) => {
      const organizationId = alpha.organization.id;
      const method = await db.paymentMethod.create({
        data: { organizationId, name: `Efectivo ${randomUUID()}`, type: 'CASH' },
      });
      const seller = await db.seller.create({ data: { organizationId, name: `Vendedor ${randomUUID()}` } });
      const created = await db.sale.create({
        data: {
          organizationId,
          sellerId: seller.id,
          storeId: alpha.store.id,
          userId: cashier.id,
          shiftId,
          saleNumber: randomUUID().slice(0, 18),
          status: 'PAID',
          subtotal: total,
          total,
        },
      });
      await db.salePayment.create({
        data: { organizationId, saleId: created.id, shiftId, paymentMethodId: method.id, amount: total },
      });
      if (status === 'CANCELLED') {
        await db.sale.update({ where: { id: created.id }, data: { status, cancelledAt: new Date() } });
      }
    };

    it('suma ingresos y retiros y cuenta las ventas no anuladas, sin el efectivo esperado', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-resumen');
      await record(cashier, shiftId, withdrawal(30_000));
      await record(cashier, shiftId, withdrawal(1_000.5));
      await record(cashier, shiftId, deposit(5_000));
      await sale(shiftId, cashier, 'PAID', 12_000);
      await sale(shiftId, cashier, 'PAID', 8_000);
      await sale(shiftId, cashier, 'CANCELLED', 3_000);

      const res = await summary(cashier);

      expect(res.status).toBe(200);
      // Exactly these fields: the expected cash is not among them.
      expect(res.body).toEqual({ summary: { shiftId, deposits: 5_000, withdrawals: 31_000.5, salesCount: 2 } });
    });

    it('es solo del turno propio: sin turno, null', async () => {
      await cashierWithShift(alpha, 'alfa-resumen-ajeno');

      expect((await summary(alpha.admin)).body).toEqual({ summary: null });
      expect((await summary(beta.owner)).body).toEqual({ summary: null });
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(SUMMARY);

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'get', SUMMARY);
    });
  });
});
