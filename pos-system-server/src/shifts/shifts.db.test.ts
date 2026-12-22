import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const CURRENT = '/api/v1/shifts/current';
const OPTIONS = '/api/v1/shifts/options';
const SHIFTS = '/api/v1/shifts';

describe('turnos: actual, opciones de caja y apertura', () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let northStore: { id: string; name: string };
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const admin = async (tenant: Tenant, label: string, storeId: string | null = tenant.store.id) => {
    const member = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: member.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: storeId },
    });
    return member;
  };

  const register = (tenant: Tenant, name: string, storeId = tenant.store.id, fields: { isActive?: boolean } = {}) =>
    db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId, name, ...fields },
      select: { id: true, name: true },
    });

  const closedShift = (tenant: Tenant, cashRegisterId: string, by: Member, countedCash: number, closedAt: Date) =>
    db.cashShift.create({
      data: {
        organizationId: tenant.organization.id,
        cashRegisterId,
        openedById: by.id,
        openedAt: new Date(closedAt.getTime() - 3_600_000),
        base: 0,
        status: 'CLOSED',
        closedById: by.id,
        closedAt,
        countedCash,
        expectedCash: countedCash,
        difference: 0,
      },
    });

  const current = async (member: Member) => {
    const res = await request(app).get(CURRENT).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', CURRENT);
    return res;
  };

  const options = async (member: Member, query: Record<string, string> = {}) => {
    const res = await request(app).get(OPTIONS).query(query).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', OPTIONS);
    return res;
  };

  const open = async (member: Member, body: unknown, key: string | null = randomUUID()) => {
    const req = request(app).post(SHIFTS).set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send(body as object);
    assertMatchesContract(contract, res, 'post', SHIFTS);
    return res;
  };

  const shiftsOf = (cashRegisterId: string) => db.cashShift.count({ where: { cashRegisterId } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-turnos');
    beta = await fixtures.createTenant('beta-turnos');
    northStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda Norte', address: 'Calle 2' },
      select: { id: true, name: true },
    });
  });
  afterAll(() => fixtures.cleanUp());

  describe('GET /api/v1/shifts/current', () => {
    it('sin turno abierto responde shift null', async () => {
      const res = await current(alpha.admin);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ shift: null, lastSellerId: null, movements: [] });
    });

    it('devuelve el turno abierto de quien pregunta, nunca el de otro', async () => {
      const caja = await register(alpha, 'Caja actual');
      const cashier = await admin(alpha, 'alfa-cajero-actual');
      const opened = await open(cashier, { cashRegisterId: caja.id, base: 50000 });
      expect(opened.status).toBe(201);

      const res = await current(cashier);

      expect(res.status).toBe(200);
      expect(res.body.shift).toEqual({
        id: opened.body.id,
        status: 'OPEN',
        openedAt: expect.any(String),
        base: 50000,
        lastCountedCash: null,
        baseDifference: null,
        cashRegister: { id: caja.id, name: 'Caja actual' },
        store: { id: alpha.store.id, name: alpha.store.name },
        openedBy: { id: cashier.id, name: cashier.name },
        count: null,
      });
      expect(res.body.lastSellerId).toBeNull();
      expect(res.body.movements).toEqual([]);
      expect((await current(alpha.owner)).body).toEqual({ shift: null, lastSellerId: null, movements: [] });
    });

    it('trae el vendedor de la última venta y los movimientos del turno, del más antiguo al más reciente', async () => {
      const caja = await register(alpha, 'Caja contexto');
      const cashier = await admin(alpha, 'alfa-cajero-contexto');
      const opened = await open(cashier, { cashRegisterId: caja.id, base: 80000 });
      const organizationId = alpha.organization.id;
      const first = await db.seller.create({ data: { organizationId, name: 'Primera vendedora' } });
      const last = await db.seller.create({ data: { organizationId, name: 'Última vendedora' } });
      const sale = (sellerId: string, createdAt: Date) =>
        db.sale.create({
          data: {
            organizationId,
            sellerId,
            storeId: alpha.store.id,
            userId: cashier.id,
            shiftId: opened.body.id,
            saleNumber: randomUUID().slice(0, 18),
            status: 'PAID',
            subtotal: 1000,
            total: 1000,
            createdAt,
          },
        });
      await sale(first.id, new Date('2026-12-01T10:00:00Z'));
      await sale(last.id, new Date('2026-12-01T11:00:00Z'));
      const movement = (type: 'WITHDRAWAL' | 'DEPOSIT', amount: number, reason: string, createdAt: Date) =>
        db.cashMovement.create({
          data: { organizationId, shiftId: opened.body.id, createdById: cashier.id, type, amount, reason, createdAt },
        });
      await movement('DEPOSIT', 5000, 'Cambio', new Date('2026-12-01T10:30:00Z'));
      await movement('WITHDRAWAL', 2000, 'Caja fuerte', new Date('2026-12-01T10:10:00Z'));

      const res = await current(cashier);

      expect(res.body.lastSellerId).toBe(last.id);
      expect(res.body.movements).toEqual([
        {
          id: expect.any(String),
          shiftId: opened.body.id,
          type: 'WITHDRAWAL',
          amount: 2000,
          reason: 'Caja fuerte',
          createdAt: '2026-12-01T10:10:00.000Z',
          createdBy: { id: cashier.id, name: cashier.name },
        },
        expect.objectContaining({ type: 'DEPOSIT', amount: 5000, reason: 'Cambio' }),
      ]);
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(CURRENT);

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'get', CURRENT);
    });
  });

  describe('GET /api/v1/shifts/options', () => {
    let store: Tenant;
    let free: { id: string };
    let busy: { id: string };
    let north: { id: string };
    let holder: Member;

    beforeAll(async () => {
      store = await fixtures.createTenant('gamma-opciones');
      free = await register(store, 'Caja 1');
      busy = await register(store, 'Caja 2');
      await register(store, 'Caja inactiva', store.store.id, { isActive: false });
      const otherStore = await db.store.create({
        data: { organizationId: store.organization.id, name: 'Sucursal', address: 'Calle 3' },
        select: { id: true },
      });
      north = await register(store, 'Caja Sucursal', otherStore.id);
      holder = await admin(store, 'gamma-titular');
      await closedShift(store, free.id, holder, 30000, new Date('2026-12-01T20:00:00Z'));
      await closedShift(store, free.id, holder, 42500, new Date('2026-12-02T20:00:00Z'));
      expect((await open(holder, { cashRegisterId: busy.id, base: 0 })).status).toBe(201);
    });

    it('el administrador ve las cajas activas de su tienda, libres u ocupadas y por quién, con el último cierre', async () => {
      const res = await options(store.admin);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        {
          id: free.id,
          name: 'Caja 1',
          store: { id: store.store.id, name: store.store.name },
          lastCountedCash: 42500,
          openShift: null,
        },
        {
          id: busy.id,
          name: 'Caja 2',
          store: { id: store.store.id, name: store.store.name },
          lastCountedCash: null,
          openShift: { id: expect.any(String), openedAt: expect.any(String), openedBy: { id: holder.id, name: holder.name } },
        },
      ]);
    });

    it('el administrador no recibe otra tienda aunque la pida', async () => {
      const res = await options(store.admin, { storeId: north.id });

      expect(res.body.data.map((option: { name: string }) => option.name)).toEqual(['Caja 1', 'Caja 2']);
    });

    it('el propietario ve las cajas de todas sus tiendas, por tienda y nombre, y puede filtrar por una', async () => {
      const all = await options(store.owner);
      expect(all.body.data.map((option: { name: string }) => option.name)).toEqual(['Caja Sucursal', 'Caja 1', 'Caja 2']);

      const sucursal = await db.cashRegister.findUniqueOrThrow({ where: { id: north.id }, select: { storeId: true } });
      const one = await options(store.owner, { storeId: sucursal.storeId });
      expect(one.body.data.map((option: { name: string }) => option.name)).toEqual(['Caja Sucursal']);
    });

    it('el administrador sin tienda asignada recibe 403', async () => {
      const homeless = await admin(store, 'gamma-sin-tienda', null);

      const res = await options(homeless);

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('No tienes una tienda asignada. Pide al propietario que te asigne una');
    });

    it('otra organización no ve ninguna caja ajena', async () => {
      const res = await options(beta.owner);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('rechaza una tienda que no es un UUID con 422', async () => {
      const res = await options(store.owner, { storeId: 'nada' });

      expect(res.status).toBe(422);
    });
  });

  describe('POST /api/v1/shifts', () => {
    it('el administrador abre en una caja de su tienda; la base distinta del último cierre deja la diferencia', async () => {
      const caja = await register(alpha, 'Caja apertura');
      const cashier = await admin(alpha, 'alfa-apertura');
      await closedShift(alpha, caja.id, cashier, 100000, new Date('2026-12-03T20:00:00Z'));

      const res = await open(cashier, { cashRegisterId: caja.id, base: 95000 });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'OPEN',
        base: 95000,
        lastCountedCash: 100000,
        baseDifference: -5000,
        cashRegister: { id: caja.id, name: 'Caja apertura' },
        openedBy: { id: cashier.id },
      });
    });

    it('la misma base que el último cierre no deja diferencia', async () => {
      const caja = await register(alpha, 'Caja sin diferencia');
      const cashier = await admin(alpha, 'alfa-sin-diferencia');
      await closedShift(alpha, caja.id, cashier, 20000, new Date('2026-12-03T20:00:00Z'));

      const res = await open(cashier, { cashRegisterId: caja.id, base: 20000 });

      expect(res.body).toMatchObject({ base: 20000, lastCountedCash: 20000, baseDifference: 0 });
    });

    it('el administrador no abre en una caja de otra tienda', async () => {
      const caja = await register(alpha, 'Caja norte', northStore.id);
      const cashier = await admin(alpha, 'alfa-fuera-de-tienda');

      const res = await open(cashier, { cashRegisterId: caja.id, base: 0 });

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo puedes abrir turnos en una caja de tu tienda asignada');
      expect(await shiftsOf(caja.id)).toBe(0);
    });

    it('el propietario abre en cualquier tienda de su organización', async () => {
      const caja = await register(alpha, 'Caja norte propietario', northStore.id);

      const res = await open(alpha.owner, { cashRegisterId: caja.id, base: 1000 });

      expect(res.status).toBe(201);
      expect(res.body.store).toEqual({ id: northStore.id, name: 'Tienda Norte' });
    });

    it('otra organización no abre en una caja ajena: 404', async () => {
      const caja = await register(alpha, 'Caja ajena');

      const res = await open(beta.owner, { cashRegisterId: caja.id, base: 0 });

      expect(res.status).toBe(404);
      expect(res.body.detail).toBe('Caja no encontrada');
      expect(await shiftsOf(caja.id)).toBe(0);
    });

    it('una caja inactiva no se abre: 404', async () => {
      const caja = await register(alpha, 'Caja apagada', alpha.store.id, { isActive: false });

      expect((await open(alpha.owner, { cashRegisterId: caja.id, base: 0 })).status).toBe(404);
    });

    it('una caja con turno abierto responde 409', async () => {
      const caja = await register(alpha, 'Caja ocupada');
      const first = await admin(alpha, 'alfa-primero');
      const second = await admin(alpha, 'alfa-segundo');
      expect((await open(first, { cashRegisterId: caja.id, base: 0 })).status).toBe(201);

      const res = await open(second, { cashRegisterId: caja.id, base: 0 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('La caja ya tiene un turno abierto');
    });

    it('quien ya tiene un turno abierto no abre otro: 409', async () => {
      const [one, two] = [await register(alpha, 'Caja propia 1'), await register(alpha, 'Caja propia 2')];
      const cashier = await admin(alpha, 'alfa-doble');
      expect((await open(cashier, { cashRegisterId: one.id, base: 0 })).status).toBe(201);

      const res = await open(cashier, { cashRegisterId: two.id, base: 0 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Ya tienes un turno abierto. Ciérralo antes de abrir otro');
    });

    it('de dos aperturas a la vez en la misma caja solo gana una', async () => {
      const caja = await register(alpha, 'Caja carrera');
      const runners = await Promise.all([admin(alpha, 'alfa-carrera-1'), admin(alpha, 'alfa-carrera-2')]);
      await Promise.all(runners.map((runner) => as(runner)));

      const results = await Promise.all(runners.map((runner) => open(runner, { cashRegisterId: caja.id, base: 0 })));

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(results.find((res) => res.status === 409)?.body.detail).toBe('La caja ya tiene un turno abierto');
      expect(await shiftsOf(caja.id)).toBe(1);
    });

    it('de dos aperturas a la vez de la misma persona solo gana una', async () => {
      const cajas = [await register(alpha, 'Caja doble 1'), await register(alpha, 'Caja doble 2')];
      const cashier = await admin(alpha, 'alfa-doble-carrera');
      await as(cashier);

      const results = await Promise.all(cajas.map((caja) => open(cashier, { cashRegisterId: caja.id, base: 0 })));

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(results.find((res) => res.status === 409)?.body.detail).toBe(
        'Ya tienes un turno abierto. Ciérralo antes de abrir otro',
      );
    });

    it('valida el cuerpo: base negativa o sin caja, 422 con los campos', async () => {
      const res = await open(alpha.owner, { base: -1 });

      expect(res.status).toBe(422);
      expect(res.body.errors.map((error: { field: string }) => error.field).sort()).toEqual(['base', 'cashRegisterId']);
    });
  });

  it('un campo desconocido responde 422 y no abre el turno', async () => {
    const caja = await register(alpha, 'Caja campo de más');
    const cashier = await admin(alpha, 'alfa-campo-de-mas');

    const res = await open(cashier, { cashRegisterId: caja.id, base: 1_000, zzz: 1 });

    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    expect(await shiftsOf(caja.id)).toBe(0);
  });

  describe('Idempotency-Key en POST /api/v1/shifts', () => {
    it('es obligatoria y debe ser un UUID', async () => {
      const caja = await register(alpha, 'Caja sin clave');

      const missing = await open(alpha.admin, { cashRegisterId: caja.id, base: 0 }, null);
      const invalid = await open(alpha.admin, { cashRegisterId: caja.id, base: 0 }, 'no-es-uuid');

      expect(missing.status).toBe(422);
      expect(missing.body.errors).toEqual([{ field: 'Idempotency-Key', message: expect.any(String) }]);
      expect(invalid.status).toBe(422);
      expect(await shiftsOf(caja.id)).toBe(0);
    });

    it('la misma clave y el mismo cuerpo abren un solo turno y repiten la respuesta', async () => {
      const caja = await register(alpha, 'Caja reintento');
      const cashier = await admin(alpha, 'alfa-reintento');
      const key = randomUUID();

      const first = await open(cashier, { cashRegisterId: caja.id, base: 7000 }, key);
      const retry = await open(cashier, { base: 7000, cashRegisterId: caja.id }, key);

      expect(first.status).toBe(201);
      expect(retry.status).toBe(201);
      expect(retry.body).toEqual(first.body);
      expect(await shiftsOf(caja.id)).toBe(1);
    });

    it('dos reintentos a la vez con la misma clave abren un solo turno', async () => {
      const caja = await register(alpha, 'Caja reintento simultáneo');
      const cashier = await admin(alpha, 'alfa-reintento-simultaneo');
      await as(cashier);
      const key = randomUUID();

      const results = await Promise.all([1, 2].map(() => open(cashier, { cashRegisterId: caja.id, base: 0 }, key)));

      expect(results.map((res) => res.status)).toEqual([201, 201]);
      expect(results[1]?.body).toEqual(results[0]?.body);
      expect(await shiftsOf(caja.id)).toBe(1);
    });

    it('la misma clave con otro cuerpo responde 422 y no abre nada', async () => {
      const caja = await register(alpha, 'Caja otro cuerpo');
      const cashier = await admin(alpha, 'alfa-otro-cuerpo');
      const key = randomUUID();
      expect((await open(cashier, { cashRegisterId: caja.id, base: 1000 }, key)).status).toBe(201);

      const res = await open(cashier, { cashRegisterId: caja.id, base: 2000 }, key);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('Esta Idempotency-Key ya se usó con otra petición');
      expect(await shiftsOf(caja.id)).toBe(1);
    });

    it('un error no guarda la clave: el reintento vuelve a intentarlo', async () => {
      const caja = await register(alpha, 'Caja tras error');
      const blocker = await admin(alpha, 'alfa-bloqueo');
      const cashier = await admin(alpha, 'alfa-tras-error');
      expect((await open(blocker, { cashRegisterId: caja.id, base: 0 })).status).toBe(201);
      const key = randomUUID();
      expect((await open(cashier, { cashRegisterId: caja.id, base: 0 }, key)).status).toBe(409);

      await db.cashShift.updateMany({
        where: { cashRegisterId: caja.id, status: 'OPEN' },
        data: { status: 'CLOSED', closedAt: new Date(), closedById: blocker.id, countedCash: 0, expectedCash: 0, difference: 0 },
      });

      expect((await open(cashier, { cashRegisterId: caja.id, base: 0 }, key)).status).toBe(201);
    });

    it('las claves son de cada persona y de cada organización', async () => {
      const key = randomUUID();
      const alphaCaja = await register(alpha, 'Caja clave compartida');
      const betaCaja = await register(beta, 'Caja clave beta');
      const cashier = await admin(alpha, 'alfa-clave-compartida');

      const mine = await open(cashier, { cashRegisterId: alphaCaja.id, base: 0 }, key);
      const theirs = await open(beta.admin, { cashRegisterId: betaCaja.id, base: 0 }, key);

      expect(mine.status).toBe(201);
      expect(theirs.status).toBe(201);
      expect(theirs.body.id).not.toBe(mine.body.id);
    });

    it('una clave de hace más de 24 horas ya no cuenta', async () => {
      const [one, two] = [await register(alpha, 'Caja vencida 1'), await register(alpha, 'Caja vencida 2')];
      const cashier = await admin(alpha, 'alfa-vencida');
      const key = randomUUID();
      const first = await open(cashier, { cashRegisterId: one.id, base: 0 }, key);
      await db.cashShift.update({
        where: { id: first.body.id },
        data: { status: 'CLOSED', closedAt: new Date(), closedById: cashier.id, countedCash: 0, expectedCash: 0, difference: 0 },
      });
      await db.idempotencyKey.updateMany({
        where: { userId: cashier.id },
        data: { createdAt: new Date(Date.now() - 25 * 3_600_000) },
      });

      const res = await open(cashier, { cashRegisterId: two.id, base: 0 }, key);

      expect(res.status).toBe(201);
      expect(res.body.cashRegister.id).toBe(two.id);
    });
  });
});
