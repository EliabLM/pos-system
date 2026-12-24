import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const SUPPLIERS = '/api/v1/suppliers';
const SUPPLIER = '/api/v1/suppliers/{id}';

describe('proveedores por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const send = async (method: HttpMethod, path: string, cookie: string, body?: object, id = '') => {
    const pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const list = async (cookie: string, query: Record<string, string | number> = {}) => {
    const res = await request(app).get(SUPPLIERS).query(query).set('cookie', cookie);
    assertMatchesContract(contract, res, 'get', SUPPLIERS);
    return res;
  };
  const names = (res: request.Response) => (res.body.data as { name: string }[]).map((item) => item.name);

  const create = (body: object, cookie = owner) => send('post', SUPPLIERS, cookie, body);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    const org = { organizationId: alpha.organization.id };
    await db.supplier.createMany({
      data: [
        { ...org, name: 'Andina', contactName: 'Marta', taxId: '900-1', email: 'andina@pos.test', phone: '3001' },
        { ...org, name: 'Bavaria', taxId: '900-2', city: 'Bogotá', department: 'Cundinamarca' },
        { ...org, name: 'Caribe' },
        { ...org, name: 'Dormido', isActive: false },
        { ...org, name: 'Borrado', isDeleted: true, deletedAt: new Date() },
        { organizationId: beta.organization.id, name: 'De beta', taxId: '900-9' },
      ],
    });
  });
  afterAll(async () => {
    await db.supplier.deleteMany({ where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } } });
    await fixtures.cleanUp();
  });

  describe('GET /suppliers', () => {
    it('lista por nombre los activos de la organización, nunca los borrados', async () => {
      const res = await list(owner);

      expect(res.status).toBe(200);
      expect(names(res)).toEqual(['Andina', 'Bavaria', 'Caribe']);
      expect(res.body.data[0]).toEqual({
        id: expect.any(String),
        name: 'Andina',
        contactName: 'Marta',
        email: 'andina@pos.test',
        phone: '3001',
        address: null,
        city: null,
        department: null,
        taxId: '900-1',
        isActive: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
    });

    it('filtra por estado', async () => {
      expect(names(await list(owner, { status: 'inactive' }))).toEqual(['Dormido']);
      expect(names(await list(owner, { status: 'all' }))).toEqual(['Andina', 'Bavaria', 'Caribe', 'Dormido']);
    });

    it('filtra por ciudad y por departamento', async () => {
      expect(names(await list(owner, { city: 'Bogotá' }))).toEqual(['Bavaria']);
      expect(names(await list(owner, { department: 'Cundinamarca' }))).toEqual(['Bavaria']);
      expect(names(await list(owner, { city: 'Bogotá', department: 'Valle' }))).toEqual([]);
    });

    it.each(['andi', 'MARTA', 'andina@', '3001', '900-1'])('busca «%s» en nombre, contacto, correo, teléfono y NIT', async (search) => {
      expect(names(await list(owner, { search }))).toEqual(['Andina']);
    });

    it('pagina por cursor sin repetir ni saltar', async () => {
      const first = await list(owner, { limit: 2 });
      const second = await list(owner, { limit: 2, cursor: first.body.pageInfo.nextCursor });

      expect(names(first)).toEqual(['Andina', 'Bavaria']);
      expect(names(second)).toEqual(['Caribe']);
      expect(second.body.pageInfo).toEqual({ nextCursor: null });
      expect((await list(owner, { cursor: 'no-es-un-cursor' })).status).toBe(422);
    });

    it('cada organización ve los suyos y el administrador ninguno', async () => {
      expect(names(await list(betaOwner))).toEqual(['De beta']);
      expect((await list(admin)).status).toBe(403);
    });
  });

  describe('POST /suppliers', () => {
    it('crea el proveedor en la organización del propietario; lo vacío queda sin dato', async () => {
      const res = await create({ name: ' Nuevo ', taxId: '', email: '  ' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ name: 'Nuevo', taxId: null, email: null, isActive: true });
      expect(await db.supplier.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({
        organizationId: alpha.organization.id,
      });
      expect((await create({ name: 'Otro sin NIT', taxId: '' })).status).toBe(201);
    });

    it.each([
      [{ taxId: '900-2' }, 'Ya existe un proveedor con ese NIT/RUC'],
      [{ email: 'andina@pos.test' }, 'Ya existe un proveedor con ese email'],
    ])('no repite %o', async (fields, detail) => {
      const res = await create({ name: 'Copia', ...fields });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(detail);
    });

    it('otra organización puede usar el mismo NIT', async () => {
      expect((await create({ name: 'Bavaria', taxId: '900-2' }, betaOwner)).status).toBe(201);
    });

    it('responde 422 sin nombre y 403 al administrador', async () => {
      expect((await create({})).status).toBe(422);
      expect((await create({ name: 'Del administrador' }, admin)).status).toBe(403);
      expect(await db.supplier.count({ where: { name: 'Del administrador' } })).toBe(0);
    });
  });

  it('un campo desconocido responde 422, al crear y al editar, y no guarda nada', async () => {
    const { id } = (await create({ name: 'Sin tocar' })).body as { id: string };

    const post = await create({ name: 'Con campo de más', organizationId: beta.organization.id });
    const patch = await send('patch', SUPPLIER, owner, { name: 'Editado de más', noExiste: true }, id);

    for (const res of [post, patch]) {
      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    }
    expect(await db.supplier.count({ where: { name: { in: ['Con campo de más', 'Editado de más'] } } })).toBe(0);
    expect(await db.supplier.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: 'Sin tocar' });
  });

  describe('PATCH /suppliers/{id}', () => {
    const idOf = async (body: object) => (await create(body)).body.id as string;

    it('edita, desactiva y reactiva', async () => {
      const id = await idOf({ name: 'Por editar', taxId: '800-1', city: 'Cali' });

      const edited = await send('patch', SUPPLIER, owner, { name: 'Editado', city: '', taxId: '800-1' }, id);
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ id, name: 'Editado', city: null, taxId: '800-1' });
      expect((await send('patch', SUPPLIER, owner, { isActive: false }, id)).body).toMatchObject({ isActive: false });
      expect((await send('patch', SUPPLIER, owner, { isActive: true }, id)).body).toMatchObject({ isActive: true });
    });

    it('no toma el NIT ni el correo de otro', async () => {
      const id = await idOf({ name: 'Quiere repetir' });

      expect((await send('patch', SUPPLIER, owner, { taxId: '900-1' }, id)).status).toBe(409);
      expect((await send('patch', SUPPLIER, owner, { email: 'andina@pos.test' }, id)).status).toBe(409);
    });

    it('sin nada que cambiar responde 422', async () => {
      const id = await idOf({ name: 'Quieto' });

      expect((await send('patch', SUPPLIER, owner, {}, id)).status).toBe(422);
    });

    it('el administrador recibe 403 y otra organización 404', async () => {
      const id = await idOf({ name: 'Ajeno' });

      expect((await send('patch', SUPPLIER, admin, { name: 'x' }, id)).status).toBe(403);
      expect((await send('patch', SUPPLIER, betaOwner, { name: 'x' }, id)).status).toBe(404);
      expect(await db.supplier.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: 'Ajeno' });
    });
  });

  describe('DELETE /suppliers/{id}', () => {
    const remove = (id: string, cookie = owner) => send('delete', SUPPLIER, cookie, undefined, id);

    it('elimina un proveedor sin compras y lo registra en la Bitácora', async () => {
      const id = (await create({ name: 'Para borrar' })).body.id as string;

      const res = await remove(id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id });
      expect(names(await list(owner, { status: 'all' }))).not.toContain('Para borrar');
      expect(await db.auditLog.count({ where: { action: 'SOFT_DELETE', targetId: id } })).toBe(1);
      expect((await remove(id)).status).toBe(404);
    });

    it('con compras responde 422 con el mensaje de la web y no lo elimina', async () => {
      const id = (await create({ name: 'Con compras' })).body.id as string;
      const org = { organizationId: alpha.organization.id };
      await db.purchase.create({
        data: { ...org, supplierId: id, purchaseNumber: 'C-DEL-1', total: 1000, purchaseDate: new Date() },
      });

      const res = await remove(id);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(
        'No se puede eliminar el proveedor porque tiene compras o saldos iniciales registrados. Desactívalo en su lugar.',
      );
      expect(names(await list(owner))).toContain('Con compras');
      await db.purchase.deleteMany({ where: { supplierId: id } });
    });

    it('el administrador recibe 403 y otra organización 404', async () => {
      const id = (await create({ name: 'Ajeno' })).body.id as string;

      expect((await remove(id, admin)).status).toBe(403);
      expect((await remove(id, betaOwner)).status).toBe(404);
      expect(names(await list(owner))).toContain('Ajeno');
    });
  });

  it('@pos/api-client crea, edita y lista con sus tipos', async () => {
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const created = await unwrap(api.POST('/api/v1/suppliers', { body: { name: 'Zeta' } }));
      await unwrap(
        api.PATCH('/api/v1/suppliers/{id}', { params: { path: { id: created.id } }, body: { city: 'Cali' } }),
      );
      const page = await unwrap(api.GET('/api/v1/suppliers', { params: { query: { search: 'zeta' } } }));

      expect(page.data).toMatchObject([{ id: created.id, name: 'Zeta', city: 'Cali' }]);
    } finally {
      await server.close();
    }
  });
});
