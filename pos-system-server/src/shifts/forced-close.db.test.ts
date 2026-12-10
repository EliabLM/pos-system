import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SHIFTS = '/api/v1/shifts';
const UNCLOSED = '/api/v1/shifts/unclosed';
const COUNT = '/api/v1/shifts/{id}/count';
const FORCE = '/api/v1/shifts/{id}/force-close';

describe('turnos: cierre forzado del propietario', { timeout: 20_000 }, () => {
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
    const label = `forzado-${++people}`;
    const member = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: member.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    const caja = await db.cashRegister.create({
      data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: `Caja ${label}` },
      select: { id: true, name: true },
    });
    return { member, caja };
  };

  /** A cashier with an open shift of base 100.000. */
  const withShift = async () => {
    const person = await cashier();
    const res = await request(app)
      .post(SHIFTS)
      .set('cookie', await as(person.member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: person.caja.id, base: 100_000 });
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
  const count = (member: Member, shiftId: string, countedCash: number) =>
    write(COUNT, member, shiftId, { countedCash }, randomUUID());

  const force = (member: Member, shiftId: string, body: object, key: string | null = randomUUID()) =>
    write(FORCE, member, shiftId, body, key);
  const stored = (id: string) => db.cashShift.findUniqueOrThrow({ where: { id } });

  const unclosed = async (member: Member) => {
    const res = await request(app).get(UNCLOSED).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', UNCLOSED);
    return res;
  };
  const listed = async (shiftId: string) => {
    const res = await unclosed(alpha.owner);
    expect(res.status).toBe(200);
    return res.body.data.find((shift: { id: string }) => shift.id === shiftId);
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-forzado');
    beta = await fixtures.createTenant('beta-forzado');
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('forzar un turno abierto', () => {
    it('con el conteo y la nota del propietario lo cierra y lo marca como forzado', async () => {
      const { member, shiftId } = await withShift();

      const res = await force(alpha.owner, shiftId, { countedCash: 90_000, note: 'Se fue sin cerrar' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: shiftId,
        status: 'CLOSED',
        openedBy: { id: member.id },
        count: { countedCash: 90_000, expectedCash: 100_000, difference: -10_000 },
      });
      expect(await stored(shiftId)).toMatchObject({
        forced: true,
        closedById: alpha.owner.id,
        closingNote: 'Se fue sin cerrar',
      });
      expect(await listed(shiftId)).toBeUndefined();
    });

    it('sin descuadre la nota es opcional', async () => {
      const { shiftId } = await withShift();

      expect((await force(alpha.owner, shiftId, { countedCash: 100_000 })).status).toBe(200);
      expect(await stored(shiftId)).toMatchObject({ status: 'CLOSED', forced: true });
    });

    it('exige el conteo: no existe cierre sin contar', async () => {
      const { shiftId } = await withShift();

      const res = await force(alpha.owner, shiftId, { note: 'Sin contar' });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('Cuenta el efectivo de la caja para forzar el cierre');
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('con descuadre exige la nota y, sin ella, tampoco guarda el conteo', async () => {
      const { shiftId } = await withShift();

      const res = await force(alpha.owner, shiftId, { countedCash: 90_000 });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('Escribe una nota que explique el descuadre');
      expect(await stored(shiftId)).toMatchObject({ status: 'OPEN', countedCash: null, forced: false });
    });
  });

  describe('forzar un turno en cierre', () => {
    it('usa el conteo guardado del responsable y solo recibe la nota', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, 99_000);

      const res = await force(alpha.owner, shiftId, { note: 'Se desconectó' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: 'CLOSED',
        count: { countedCash: 99_000, expectedCash: 100_000, difference: -1000 },
      });
      expect(await stored(shiftId)).toMatchObject({ forced: true, closedById: alpha.owner.id });
    });

    it('rechaza otro monto, también si es igual al guardado', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, 99_000);

      for (const countedCash of [100_000, 99_000]) {
        const res = await force(alpha.owner, shiftId, { countedCash, note: 'Recuento' });
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe('El turno ya tiene su conteo: no se vuelve a contar');
      }
      expect(await stored(shiftId)).toMatchObject({ status: 'CLOSING', forced: false });
      expect((await stored(shiftId)).countedCash?.toNumber()).toBe(99_000);
    });

    it('si el propietario contó y cierra después con la nota, queda forzado', async () => {
      const { shiftId } = await withShift();
      await count(alpha.owner, shiftId, 100_000);

      expect((await force(alpha.owner, shiftId, {})).status).toBe(200);
      expect((await stored(shiftId)).forced).toBe(true);
    });
  });

  describe('quién puede forzar', () => {
    it('un administrador recibe 403, en un turno ajeno y en el propio', async () => {
      const { member, shiftId } = await withShift();
      const other = await cashier();

      for (const admin of [other.member, member]) {
        const res = await force(admin, shiftId, { countedCash: 100_000 });
        expect(res.status).toBe(403);
        expect(res.body.detail).toBe('Solo el propietario puede hacer un cierre forzado');
      }
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('otra organización recibe 404', async () => {
      const { shiftId } = await withShift();

      const res = await force(beta.owner, shiftId, { countedCash: 100_000 });

      expect(res.status).toBe(404);
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('el propietario no fuerza su propio turno: lo cierra como cualquiera', async () => {
      const caja = await db.cashRegister.create({
        data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: 'Caja del propietario' },
        select: { id: true },
      });
      const opened = await request(app)
        .post(SHIFTS)
        .set('cookie', await as(alpha.owner))
        .set('idempotency-key', randomUUID())
        .send({ cashRegisterId: caja.id, base: 0 });

      const res = await force(alpha.owner, opened.body.id, { countedCash: 0 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno es tuyo: ciérralo desde tu turno');
      expect((await stored(opened.body.id)).status).toBe('OPEN');
    });

    it('un turno cerrado no se vuelve a forzar', async () => {
      const { shiftId } = await withShift();
      await force(alpha.owner, shiftId, { countedCash: 100_000 });

      const res = await force(alpha.owner, shiftId, {});

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('El turno ya está cerrado');
    });

    it('valida el monto, los campos y el identificador', async () => {
      const { shiftId } = await withShift();

      expect((await force(alpha.owner, shiftId, { countedCash: -1 })).status).toBe(422);
      expect((await force(alpha.owner, shiftId, { countedCash: 100_000, forced: false })).status).toBe(422);
      expect((await force(alpha.owner, 'no-es-uuid', { countedCash: 0 })).status).toBe(422);
      expect((await stored(shiftId)).status).toBe('OPEN');
    });
  });

  describe('Idempotency-Key al forzar', () => {
    it('es obligatoria', async () => {
      const { shiftId } = await withShift();

      expect((await force(alpha.owner, shiftId, { countedCash: 100_000 }, null)).status).toBe(422);
      expect((await stored(shiftId)).status).toBe('OPEN');
    });

    it('un reintento repite la respuesta; con otro cuerpo, 422', async () => {
      const { shiftId } = await withShift();
      const key = randomUUID();
      const first = await force(alpha.owner, shiftId, { countedCash: 100_000 }, key);

      const retry = await force(alpha.owner, shiftId, { countedCash: 100_000 }, key);
      const changed = await force(alpha.owner, shiftId, { countedCash: 90_000, note: 'x' }, key);

      expect(first.status).toBe(200);
      expect(retry.status).toBe(200);
      expect(retry.body).toEqual(first.body);
      expect(changed.status).toBe(422);
    });
  });

  describe('turnos sin cerrar', () => {
    it('el propietario ve los abiertos con su caja, su responsable y desde cuándo, sin el esperado', async () => {
      const { member, caja, shiftId } = await withShift();

      expect(await listed(shiftId)).toMatchObject({
        status: 'OPEN',
        cashRegister: { id: caja.id, name: caja.name },
        store: { id: alpha.store.id, name: alpha.store.name },
        openedBy: { id: member.id, name: member.name },
        openedAt: expect.any(String),
        count: null,
      });
    });

    it('ve los que están en cierre con el conteo guardado', async () => {
      const { member, shiftId } = await withShift();
      await count(member, shiftId, 99_000);

      expect(await listed(shiftId)).toMatchObject({
        status: 'CLOSING',
        count: { countedCash: 99_000, expectedCash: 100_000, difference: -1000 },
      });
    });

    it('no incluye los cerrados y ordena del más antiguo al más reciente', async () => {
      const first = await withShift();
      const closed = await withShift();
      const last = await withShift();
      await count(closed.member, closed.shiftId, 100_000);
      await write('/api/v1/shifts/{id}/close', closed.member, closed.shiftId, {}, randomUUID());

      const ids = (await unclosed(alpha.owner)).body.data.map((shift: { id: string }) => shift.id);

      expect(ids).not.toContain(closed.shiftId);
      expect(ids.indexOf(first.shiftId)).toBeLessThan(ids.indexOf(last.shiftId));
    });

    it('un administrador recibe 403', async () => {
      const { member } = await withShift();

      const res = await unclosed(member);

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo el propietario puede hacer un cierre forzado');
    });

    it('otra organización no ve nada', async () => {
      await withShift();

      const res = await unclosed(beta.owner);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('sin sesión responde 401', async () => {
      expect((await request(app).get(UNCLOSED)).status).toBe(401);
    });
  });
});
