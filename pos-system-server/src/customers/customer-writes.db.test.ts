import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const CUSTOMERS = '/api/v1/customers';
const CUSTOMER = '/api/v1/customers/{id}';

describe('clientes: escrituras por HTTP', { timeout: 20_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let productId: string;
  let sellerId: string;

  const sellOnCredit = (customerId: string) =>
    request(app)
      .post('/api/v1/sales')
      .set('cookie', admin)
      .set('idempotency-key', randomUUID())
      .send({
        sellerId,
        customerId,
        status: 'CREDIT',
        dueDate: '2999-01-15',
        items: [{ productId, quantity: 1 }],
        payments: [],
      });

  const send = async (method: HttpMethod, path: string, cookie: string, body?: object, id = '', key?: string | null) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    const idempotency = key === undefined && method === 'post' ? randomUUID() : key;
    if (idempotency) pending = pending.set('idempotency-key', idempotency);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const create = (body: object, cookie = owner, key?: string | null) => send('post', CUSTOMERS, cookie, body, '', key);
  const edit = (id: string, body: object, cookie = owner) => send('patch', CUSTOMER, cookie, body, id);
  const remove = (id: string, cookie = owner) => send('delete', CUSTOMER, cookie, undefined, id);

  const given = async (fields: Record<string, unknown> = {}) =>
    (
      await db.customer.create({
        data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Ruiz', ...fields },
        select: { id: true },
      })
    ).id;
  const stored = (id: string) => db.customer.findUniqueOrThrow({ where: { id } });
  const events = async (targetId: string) => {
    const rows = await db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId },
      orderBy: { sequence: 'asc' },
      select: { metadata: true, actorUserId: true },
    });
    return rows.map((row) => ({
      event: (row.metadata as unknown as { event: string }).event,
      actorUserId: row.actorUserId,
    }));
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-clientes-escritura');
    beta = await fixtures.createTenant('beta-clientes-escritura');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    const organizationId = alpha.organization.id;
    productId = (
      await db.product.create({ data: { organizationId, name: 'Arroz', costPrice: 1, salePrice: 2000, currentStock: 10 } })
    ).id;
    sellerId = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
    const caja = await db.cashRegister.create({ data: { organizationId, storeId: alpha.store.id, name: 'Caja clientes' } });
    await send('post', '/api/v1/shifts', admin, { cashRegisterId: caja.id, base: 0 });
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('POST /customers', () => {
    it('crea el cliente activo en la organización; lo vacío queda sin dato y queda en la Bitácora', async () => {
      const res = await create({
        firstName: '  Marcela ',
        lastName: 'Ortiz',
        email: ' ',
        phone: '314 852 0147',
        document: '1036452118',
        documentType: 'CC',
        city: 'Medellín',
      });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        firstName: 'Marcela',
        lastName: 'Ortiz',
        email: null,
        phone: '314 852 0147',
        document: '1036452118',
        documentType: 'CC',
        address: null,
        city: 'Medellín',
        department: null,
        isActive: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(await stored(res.body.id)).toMatchObject({ organizationId: alpha.organization.id, email: null });
      expect(await events(res.body.id)).toEqual([
        { event: 'customer.created', actorUserId: alpha.owner.id },
      ]);
    });

    it('el administrador también lo crea, como en la web al vender', async () => {
      const res = await create({ firstName: 'Jorge', lastName: 'Restrepo' }, admin);

      expect(res.status).toBe(201);
      expect((await events(res.body.id))[0]).toMatchObject({ actorUserId: alpha.admin.id });
    });

    it('repetir la misma Idempotency-Key no lo duplica; sin ella responde 422', async () => {
      const key = randomUUID();
      const body = { firstName: 'Camila', lastName: 'Vélez' };

      const first = await create(body, owner, key);
      const again = await create(body, owner, key);

      expect(again.status).toBe(201);
      expect(again.body).toEqual(first.body);
      expect(await db.customer.count({ where: { organizationId: alpha.organization.id, firstName: 'Camila' } })).toBe(1);
      const without = await create(body, owner, null);
      expect(without.status).toBe(422);
      expect(without.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
    });

    it('no repite el documento ni el email de otro cliente; otra organización sí puede', async () => {
      await given({ document: '71254889', email: 'jorge@correo.test' });
      const person = { firstName: 'Otro', lastName: 'Cliente' };

      const sameDocument = await create({ ...person, document: '71254889' });
      const sameEmail = await create({ ...person, email: 'jorge@correo.test' });

      expect(sameDocument.status).toBe(409);
      expect(sameDocument.body.detail).toBe('Ya existe un cliente con ese documento');
      expect(sameEmail.status).toBe(409);
      expect(sameEmail.body.detail).toBe('Ya existe un cliente con ese email');
      expect((await create({ ...person, document: '71254889' }, betaOwner)).status).toBe(201);
    });

    it('dos altas a la vez con el mismo documento dejan una sola y la otra recibe 409', async () => {
      const body = { firstName: 'Doble', lastName: 'Alta', document: '999888' };

      const results = await Promise.all([create(body), create(body)]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    });

    it('sin nombre o apellido, o con un campo desconocido, responde 422 y no guarda nada', async () => {
      const before = await db.customer.count({ where: { organizationId: alpha.organization.id } });

      for (const body of [
        { firstName: ' ', lastName: 'Ruiz' },
        { firstName: 'Ana' },
        { firstName: 'Ana', lastName: 'Ruiz', isActive: false },
        { firstName: 'Ana', lastName: 'Ruiz', organizationId: beta.organization.id },
      ]) {
        expect((await create(body)).status).toBe(422);
      }
      expect(await db.customer.count({ where: { organizationId: alpha.organization.id } })).toBe(before);
    });
  });

  describe('PATCH /customers/{id}', () => {
    it('edita solo lo que se envía, borra lo vacío y queda en la Bitácora', async () => {
      const id = await given({ phone: '300', city: 'Cali' });

      const res = await edit(id, { lastName: 'Gómez', phone: '' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ firstName: 'Ana', lastName: 'Gómez', phone: null, city: 'Cali' });
      expect(await events(id)).toEqual([{ event: 'customer.updated', actorUserId: alpha.owner.id }]);
    });

    it('desactiva y reactiva', async () => {
      const id = await given();

      expect((await edit(id, { isActive: false })).body).toMatchObject({ isActive: false });
      expect((await edit(id, { isActive: true })).body).toMatchObject({ isActive: true });
      expect((await events(id)).map((entry) => entry.event)).toEqual(['customer.updated', 'customer.updated']);
    });

    it('no toma el documento de otro, con el mensaje de la web', async () => {
      await given({ document: '555' });
      const id = await given({ document: '556' });

      const res = await edit(id, { document: '555' });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Ya existe otro cliente con ese documento');
    });

    it('sin nada que cambiar responde 422; el administrador 403 y otra organización 404', async () => {
      const id = await given();

      expect((await edit(id, {})).status).toBe(422);
      expect((await edit(id, { firstName: 'X' }, admin)).status).toBe(403);
      expect((await edit(id, { isActive: false }, admin)).status).toBe(403);
      expect((await edit(id, { firstName: 'X' }, betaOwner)).status).toBe(404);
      expect(await stored(id)).toMatchObject({ firstName: 'Ana', isActive: true });
    });
  });

  describe('DELETE /customers/{id}', () => {
    it('lo elimina sin borrar la fila y queda en la Bitácora; repetirlo responde 404', async () => {
      const id = await given();

      const res = await remove(id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id });
      expect(await stored(id)).toMatchObject({ isDeleted: true, deletedAt: expect.any(Date) });
      expect((await events(id)).map((entry) => entry.event)).toEqual(['customer.deleted']);
      expect((await remove(id)).status).toBe(404);
    });

    it('con ventas responde 422 y lo conserva; el administrador 403 y otra organización 404', async () => {
      const id = await given();
      expect((await sellOnCredit(id)).status).toBe(201);

      const res = await remove(id);

      expect(res.status).toBe(422);
      expect(res.body.detail).toContain('tiene 1 venta(s) asociada(s)');
      expect((await remove(id, admin)).status).toBe(403);
      expect((await remove(id, betaOwner)).status).toBe(404);
      expect(await stored(id)).toMatchObject({ isDeleted: false });
    });
  });

  it('a un cliente desactivado desde la API no se le vende a crédito, y reactivado sí', async () => {
    const id = await given({ firstName: 'Fiado' });
    await edit(id, { isActive: false });

    const refused = await sellOnCredit(id);

    expect(refused.body.detail).toBe('El cliente está desactivado: no se le puede vender');
    await edit(id, { isActive: true });
    expect((await sellOnCredit(id)).status).toBe(201);
  });

  it('@pos/api-client crea, edita y elimina con sus tipos', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });
    try {
      const created = await unwrap(
        api.POST('/api/v1/customers', {
          params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
          body: { firstName: 'Cliente', lastName: 'Tipado' },
        }),
      );
      const path = { id: created.id };
      const edited = await unwrap(
        api.PATCH('/api/v1/customers/{id}', { params: { path }, body: { isActive: false } }),
      );
      expect(edited.isActive).toBe(false);
      expect(await unwrap(api.DELETE('/api/v1/customers/{id}', { params: { path } }))).toEqual({ id: created.id });
    } finally {
      await server.close();
    }
  });
});
