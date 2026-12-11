import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const CASH_REGISTERS = '/api/v1/cash-registers';
const CASH_REGISTER = '/api/v1/cash-registers/{id}';

describe('administrar cajas por HTTP', () => {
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

  const create = async (name: string, storeId = alpha.store.id) =>
    send('post', CASH_REGISTERS, owner, { storeId, name });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(() => fixtures.cleanUp());

  it('un campo desconocido responde 422, al crear y al editar, y no guarda nada', async () => {
    const { id } = (await create('Intacta')).body as { id: string };

    const post = await send('post', CASH_REGISTERS, owner, { storeId: alpha.store.id, name: 'De más', isActive: false });
    // La caja no cambia de tienda: al editar, `storeId` es un campo que no existe.
    const patch = await send('patch', CASH_REGISTER, owner, { name: 'Editada de más', storeId: beta.store.id }, id);

    for (const res of [post, patch]) {
      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    }
    expect(await db.cashRegister.count({ where: { name: { in: ['De más', 'Editada de más'] } } })).toBe(0);
    expect(await db.cashRegister.findUniqueOrThrow({ where: { id } })).toMatchObject({
      name: 'Intacta',
      storeId: alpha.store.id,
    });
  });

  describe('POST /cash-registers', () => {
    it('el propietario crea una caja en una tienda suya', async () => {
      const res = await create(' Caja 2 ');

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'Caja 2',
        storeId: alpha.store.id,
        storeName: alpha.store.name,
        isActive: true,
      });
      expect(await db.cashRegister.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({
        organizationId: alpha.organization.id,
      });
    });

    it('no repite el nombre dentro de la misma tienda', async () => {
      await create('Repetida');

      const res = await create('Repetida');

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Ya existe una caja con ese nombre en esta tienda');
    });

    it('en una tienda de otra organización responde 404 sin crearla', async () => {
      const res = await create('Intrusa', beta.store.id);

      expect(res.status).toBe(404);
      expect(await db.cashRegister.count({ where: { storeId: beta.store.id } })).toBe(0);
    });

    it('el administrador recibe 403', async () => {
      const res = await send('post', CASH_REGISTERS, admin, { storeId: alpha.store.id, name: 'Del administrador' });

      expect(res.status).toBe(403);
    });

    it('responde 422 sin tienda ni nombre', async () => {
      expect((await send('post', CASH_REGISTERS, owner, {})).status).toBe(422);
    });
  });

  describe('PATCH /cash-registers/{id}', () => {
    it('renombra, desactiva y reactiva la caja sin moverla de tienda', async () => {
      const { id } = (await create('Mostrador')).body as { id: string };

      const renamed = await send('patch', CASH_REGISTER, owner, { name: 'Bodega' }, id);
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({ id, name: 'Bodega', storeId: alpha.store.id });
      expect((await send('patch', CASH_REGISTER, owner, { isActive: false }, id)).body).toMatchObject({ isActive: false });
      expect((await send('patch', CASH_REGISTER, owner, { isActive: true }, id)).body).toMatchObject({ isActive: true });
    });

    it('no toma el nombre de otra caja de la tienda', async () => {
      await create('Ocupado');
      const { id } = (await create('Libre')).body as { id: string };

      expect((await send('patch', CASH_REGISTER, owner, { name: 'Ocupado' }, id)).status).toBe(409);
    });

    it('sin nada que cambiar responde 422', async () => {
      const { id } = (await create('Quieta')).body as { id: string };

      expect((await send('patch', CASH_REGISTER, owner, {}, id)).status).toBe(422);
    });

    it('el administrador recibe 403 y otra organización 404', async () => {
      const { id } = (await create('Ajena')).body as { id: string };

      expect((await send('patch', CASH_REGISTER, admin, { name: 'x' }, id)).status).toBe(403);
      expect((await send('patch', CASH_REGISTER, betaOwner, { name: 'x' }, id)).status).toBe(404);
      expect(await db.cashRegister.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: 'Ajena' });
    });

    it('la caja de una tienda borrada ya no existe', async () => {
      const gone = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Cerrada', address: 'Calle 1' },
      });
      const { id } = (await create('Huérfana', gone.id)).body as { id: string };
      await db.store.update({ where: { id: gone.id }, data: { isDeleted: true, deletedAt: new Date() } });

      expect((await send('patch', CASH_REGISTER, owner, { name: 'x' }, id)).status).toBe(404);
    });
  });

  it('una caja nunca se borra: no hay cómo pedirlo', async () => {
    const { id } = (await create('Permanente')).body as { id: string };

    const res = await request(app).delete(`/api/v1/cash-registers/${id}`).set('cookie', owner);
    await send('patch', CASH_REGISTER, owner, { isActive: false, isDeleted: true }, id);

    expect(res.status).toBe(404);
    expect(contract.paths[CASH_REGISTER]).not.toHaveProperty('delete');
    expect(await db.cashRegister.findUniqueOrThrow({ where: { id } })).toMatchObject({ isDeleted: false, deletedAt: null });
  });
});
