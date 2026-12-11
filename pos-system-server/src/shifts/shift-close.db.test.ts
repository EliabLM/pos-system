import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SHIFTS = '/api/v1/shifts';
const CURRENT = '/api/v1/shifts/current';
const COUNT = '/api/v1/shifts/{id}/count';
const CLOSE = '/api/v1/shifts/{id}/close';
const IN_CLOSING = 'Este turno está en cierre';

describe('turnos: cierre ciego con conteo fijo', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();
  let people = 0;

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  /** A new administrator of alpha with its own caja, so each test starts clean. */
  const cashier = async () => {
    const label = `cierre-${++people}`;
    const member = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: member.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    const caja = await db.cashRegister.create({
      data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: `Caja ${label}` },
      select: { id: true },
    });
    return { member, cajaId: caja.id };
  };

  const openFor = async (member: Member, cashRegisterId: string, base: number) =>
    request(app)
      .post(SHIFTS)
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId, base });

  /** A cashier with an open shift of base 100.000. */
  const withShift = async () => {
    const person = await cashier();
    const res = await openFor(person.member, person.cajaId, 100_000);
    expect(res.status).toBe(201);
    return { ...person, shiftId: res.body.id as string };
  };

  const write = async (path: string, member: Member, shiftId: string, body: object, key: string | null) => {
    const req = request(app)
      .post(path.replace('{id}', shiftId))
      .set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send(body);
    assertMatchesContract(contract, res, 'post', path);
    return res;
  };
  const count = (member: Member, shiftId: string, body: object, key: string | null = randomUUID()) =>
    write(COUNT, member, shiftId, body, key);
  const close = (member: Member, shiftId: string, body: object, key: string | null = randomUUID()) =>
    write(CLOSE, member, shiftId, body, key);

  const current = async (member: Member) => {
    const res = await request(app).get(CURRENT).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', CURRENT);
    return res.body.shift;
  };

  const stored = (id: string) => db.cashShift.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-cierre');
    beta = await fixtures.createTenant('beta-cierre');
  });
  afterAll(async () => {
    await db.cashMovement.deleteMany({ where: { organizationId: alpha.organization.id } });
    await fixtures.cleanUp();
  });

  describe('contar', () => {
    it('antes de contar el turno no revela esperado ni descuadre', async () => {
      const { member } = await withShift();

      expect(await current(member)).toMatchObject({ status: 'OPEN', count: null });
    });

    it('guarda el conteo, pasa a «En cierre» y devuelve esperado y descuadre', async () => {
      const { member, shiftId } = await withShift();
      await db.cashMovement.create({
        data: {
          organizationId: alpha.organization.id,
          shiftId,
          type: 'WITHDRAWAL',
          amount: 30_000,
          reason: 'Caja fuerte',
          createdById: member.id,
        },
      });

      const res = await count(member, shiftId, { countedCash: 69_500 });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: shiftId,
        status: 'CLOSING',
        count: { countedCash: 69_500, expectedCash: 70_000, difference: -500 },
      });
      expect(await current(member)).toEqual(res.body);
    });

    it('el conteo queda fijo: contar otra vez responde 409 y no cambia nada', async () => {
      const { member, shiftId } = await withShift();
      expect((await count(member, shiftId, { countedCash: 90_000 })).status).toBe(200);

      const res = await count(member, shiftId, { countedCash: 100_000 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(IN_CLOSING);
      expect((await stored(shiftId)).countedCash?.toNumber()).toBe(90_000);
    });

    it('otro administrador recibe 403 y otra organización 404', async () => {
      const { shiftId } = await withShift();
      const other = await cashier();

      const foreign = await count(other.member, shiftId, { countedCash: 0 });
      const outsider = await count(beta.owner, shiftId, { countedCash: 0 });

      expect(foreign.status).toBe(403);
      expect(foreign.body.detail).toBe('Solo el responsable del turno puede cerrarlo');
      expect(outsider.status).toBe(404);
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('valida el monto y el identificador', async () => {
      const { member, shiftId } = await withShift();

      expect((await count(member, shiftId, { countedCash: -1 })).status).toBe(422);
      expect((await count(member, shiftId, {})).status).toBe(422);
      expect((await count(member, 'no-es-uuid', { countedCash: 0 })).status).toBe(422);
    });
  });

  it('contar con un campo desconocido responde 422 y el turno sigue abierto', async () => {
    const { member, shiftId } = await withShift();

    const res = await count(member, shiftId, { countedCash: 100_000, zzz: 1 });

    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    expect(await stored(shiftId)).toMatchObject({ status: 'OPEN', countedCash: null });
  });

  describe('cerrar', () => {
    it('con solo la nota cierra con el conteo guardado', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 99_000 });

      const res = await close(member, shiftId, { note: 'Faltante de 1.000' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: 'CLOSED',
        count: { countedCash: 99_000, expectedCash: 100_000, difference: -1000 },
      });
      const shift = await stored(shiftId);
      expect(shift).toMatchObject({ status: 'CLOSED', closingNote: 'Faltante de 1.000', closedById: member.id, forced: false });
      expect(shift.closedAt).not.toBeNull();
      expect(await current(member)).toBeNull();
    });

    it('sin descuadre la nota es opcional', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });

      const res = await close(member, shiftId, {});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('CLOSED');
    });

    it('con descuadre exige la nota', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_001 });

      for (const body of [{}, { note: null }, { note: '   ' }]) {
        const res = await close(member, shiftId, body);
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe('Escribe una nota que explique el descuadre');
      }
      expect((await stored(shiftId)).status).toBe('CLOSING');
    });

    it('rechaza otro monto contado', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 90_000 });

      const res = await close(member, shiftId, { countedCash: 100_000, note: 'Ajuste' });

      expect(res.status).toBe(422);
      expect(await stored(shiftId)).toMatchObject({ status: 'CLOSING' });
      expect((await stored(shiftId)).countedCash?.toNumber()).toBe(90_000);
    });

    it('sin conteo previo responde 409', async () => {
      const { member, shiftId } = await withShift();

      const res = await close(member, shiftId, { note: 'x' });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Primero registra el efectivo contado');
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('un turno cerrado no se vuelve a contar ni a cerrar', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });
      await close(member, shiftId, {});

      for (const res of [await count(member, shiftId, { countedCash: 0 }), await close(member, shiftId, {})]) {
        expect(res.status).toBe(409);
        expect(res.body.detail).toBe('El turno ya está cerrado');
      }
    });

    it('otro administrador recibe 403 y otra organización 404', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });
      const other = await cashier();

      expect((await close(other.member, shiftId, {})).status).toBe(403);
      expect((await close(beta.owner, shiftId, {})).status).toBe(404);
      expect((await stored(shiftId)).status).toBe('CLOSING');
    });

    it('si el propietario cierra un turno ajeno en cierre, usa el conteo guardado y queda forzado', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });

      const res = await close(alpha.owner, shiftId, {});

      expect(res.status).toBe(200);
      expect(await stored(shiftId)).toMatchObject({ status: 'CLOSED', forced: true, closedById: alpha.owner.id });
    });

    it('si el conteo lo hizo el propietario, el cierre queda forzado aunque lo termine el responsable', async () => {
      const { member, shiftId } = await withShift();
      await count(alpha.owner, shiftId, { countedCash: 100_000 });

      expect((await close(member, shiftId, {})).status).toBe(200);
      expect((await stored(shiftId)).forced).toBe(true);
    });
  });

  describe('un turno en cierre', () => {
    it('sigue ocupando su caja y a su responsable', async () => {
      const { member, cajaId, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });
      const other = await cashier();

      const sameRegister = await openFor(other.member, cajaId, 0);
      const samePerson = await openFor(member, other.cajaId, 0);
      const options = await request(app).get('/api/v1/shifts/options').set('cookie', await as(member));

      expect(sameRegister.status).toBe(409);
      expect(sameRegister.body.detail).toBe('La caja ya tiene un turno abierto');
      expect(samePerson.status).toBe(409);
      expect(samePerson.body.detail).toBe('Ya tienes un turno abierto. Ciérralo antes de abrir otro');
      expect(options.body.data.find((option: { id: string }) => option.id === cajaId).openShift).toMatchObject({
        id: shiftId,
      });
    });

    it('la base de datos tampoco deja abrir otro en la caja ni para la persona', async () => {
      const { member, cajaId, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });
      const other = await cashier();
      const insert = (cashRegisterId: string, openedById: string) =>
        db.cashShift.create({ data: { organizationId: alpha.organization.id, cashRegisterId, openedById, base: 0 } });

      await expect(insert(cajaId, other.member.id)).rejects.toThrow(/Unique constraint/);
      await expect(insert(other.cajaId, member.id)).rejects.toThrow(/Unique constraint/);
    });

    it('sale en el historial como en cierre y todavía no tiene reporte', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });
      const get = async (path: string, contractPath = path) => {
        const res = await request(app)
          .get(path.replace('{id}', shiftId))
          .set('cookie', await as(member));
        assertMatchesContract(contract, res, 'get', contractPath);
        return res;
      };

      const history = await get(SHIFTS);
      const report = await get('/api/v1/shifts/{id}/report');

      expect(history.status).toBe(200);
      expect(history.body.data).toMatchObject([{ id: shiftId, status: 'CLOSING', closedAt: null }]);
      expect(report.status).toBe(409);
      expect(report.body.detail).toBe(`${IN_CLOSING}. Ciérralo para ver el reporte`);
    });

    it('la API rechaza retiros e ingresos', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });

      for (const type of ['DEPOSIT', 'WITHDRAWAL']) {
        const body = { type, amount: 1_000, reason: 'Cambio' };
        const res = await write('/api/v1/shifts/{id}/movements', member, shiftId, body, randomUUID());
        expect(res.status).toBe(409);
        expect(res.body.detail).toBe(IN_CLOSING);
      }
      expect(await db.cashMovement.count({ where: { shiftId } })).toBe(0);
    });

    it('la base de datos rechaza movimientos', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });

      for (const type of ['DEPOSIT', 'WITHDRAWAL'] as const) {
        await expect(
          db.cashMovement.create({
            data: {
              organizationId: alpha.organization.id,
              shiftId,
              type,
              amount: 1,
              reason: 'x',
              createdById: member.id,
            },
          }),
        ).rejects.toThrow(IN_CLOSING);
      }
    });

    it('la base de datos no deja cambiar el conteo, reabrirlo ni cerrarlo con otro monto', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 90_000 });
      const update = (data: Parameters<typeof db.cashShift.update>[0]['data']) =>
        db.cashShift.update({ where: { id: shiftId }, data });

      await expect(update({ countedCash: 100_000 })).rejects.toThrow(IN_CLOSING);
      await expect(update({ expectedCash: 90_000, difference: 0 })).rejects.toThrow(IN_CLOSING);
      await expect(update({ base: 1 })).rejects.toThrow(IN_CLOSING);
      await expect(update({ status: 'OPEN' })).rejects.toThrow(IN_CLOSING);
      await expect(
        update({ status: 'CLOSED', closedAt: new Date(), closedById: member.id, countedCash: 100_000 }),
      ).rejects.toThrow(IN_CLOSING);
      expect(await stored(shiftId)).toMatchObject({ status: 'CLOSING' });
    });
  });

  describe('Idempotency-Key al contar y al cerrar', () => {
    it('es obligatoria', async () => {
      const { member, shiftId } = await withShift();

      expect((await count(member, shiftId, { countedCash: 0 }, null)).status).toBe(422);
      expect((await close(member, shiftId, {}, null)).status).toBe(422);
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('un reintento del conteo repite la respuesta; con otro monto, 422', async () => {
      const { member, shiftId } = await withShift();
      const key = randomUUID();
      const first = await count(member, shiftId, { countedCash: 80_000 }, key);

      const retry = await count(member, shiftId, { countedCash: 80_000 }, key);
      const changed = await count(member, shiftId, { countedCash: 100_000 }, key);

      expect(retry.status).toBe(200);
      expect(retry.body).toEqual(first.body);
      expect(changed.status).toBe(422);
      expect((await stored(shiftId)).countedCash?.toNumber()).toBe(80_000);
    });

    it('un reintento del cierre repite la respuesta', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, { countedCash: 100_000 });
      const key = randomUUID();
      const first = await close(member, shiftId, {}, key);

      const retry = await close(member, shiftId, {}, key);

      expect(first.status).toBe(200);
      expect(retry.status).toBe(200);
      expect(retry.body).toEqual(first.body);
    });

    it('la misma clave en otro turno es otra petición: 422', async () => {
      const one = await withShift();
      const two = await withShift();
      const key = randomUUID();
      await count(alpha.owner, one.shiftId, { countedCash: 100_000 }, key);

      const res = await count(alpha.owner, two.shiftId, { countedCash: 100_000 }, key);

      expect(res.status).toBe(422);
      expect((await stored(two.shiftId)).status).toBe('OPEN');
    });
  });
});
