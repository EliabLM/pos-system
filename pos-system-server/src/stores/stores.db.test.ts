import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const STORES = '/api/v1/stores';
const STORE = '/api/v1/stores/{id}';

describe('administrar tiendas por HTTP', () => {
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
    const url = path.replace('{id}', id);
    const pending = request(app)[method](url).set('cookie', cookie);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(() => fixtures.cleanUp());

  const storesNamed = (name: string) => db.store.findMany({ where: { organizationId: alpha.organization.id, name } });

  it('un campo desconocido responde 422, al crear y al editar, y no guarda nada', async () => {
    const post = await send('post', STORES, owner, { name: 'Con campo de más', address: 'Calle 1', lastSaleNumber: 99 });
    const patch = await send('patch', STORE, owner, { name: 'Editada de más', saleNumberPrefix: 'OTRO' }, alpha.store.id);

    for (const res of [post, patch]) {
      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    }
    expect(await storesNamed('Con campo de más')).toEqual([]);
    expect(await db.store.findUniqueOrThrow({ where: { id: alpha.store.id } })).toMatchObject({ name: alpha.store.name });
  });

  describe('POST /stores', () => {
    it('crea la tienda en la organización del propietario con su Caja principal', async () => {
      const res = await send('post', STORES, owner, {
        name: ' Sede Norte ',
        address: 'Calle 10',
        description: '',
        city: 'Cartagena',
        saleNumberPrefix: 'NOR',
      });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Sede Norte',
        address: 'Calle 10',
        description: null,
        city: 'Cartagena',
        department: null,
        phone: null,
        saleNumberPrefix: 'NOR',
        isActive: true,
      });
      const saved = await db.store.findUniqueOrThrow({ where: { id: res.body.id }, include: { cashRegisters: true } });
      expect(saved).toMatchObject({ organizationId: alpha.organization.id, lastSaleNumber: 0 });
      expect(saved.cashRegisters).toMatchObject([
        { organizationId: alpha.organization.id, name: 'Caja principal', isActive: true },
      ]);
    });

    it.each([
      ['no llega', 'Sucursal Bocagrande', undefined, 'sucursal-bocagrande'],
      ['llega vacío', 'Almacén El Cabrero', '', 'almacen-el-cabrero'],
      ['llega en blanco', '  Manga #2 (Sur)  ', '   ', 'manga-2-sur'],
      ['llega y el nombre es largo', 'Distribuidora Central de Calzado del Caribe', undefined, 'distribuidora-central-de-calza'],
      ['no llega y el nombre no tiene letras ni números', '北京 ¡!', undefined, 'tienda'],
    ])('arma el prefijo desde el nombre cuando %s', async (_case, name, saleNumberPrefix, expected) => {
      const res = await send('post', STORES, owner, { name, address: 'Calle 1', saleNumberPrefix });

      expect(res.status).toBe(201);
      expect(res.body.saleNumberPrefix).toBe(expected);
      expect(await db.store.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({
        saleNumberPrefix: expected,
      });
    });

    it('si falla la creación de la caja no queda la tienda', async () => {
      const name = `Sin caja ${alpha.organization.id}`;
      await db.$executeRawUnsafe(
        `CREATE OR REPLACE FUNCTION api349_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
           IF NEW.organization_id = '${alpha.organization.id}' THEN
             RAISE EXCEPTION 'fallo inyectado';
           END IF;
           RETURN NEW;
         END $$`,
      );
      await db.$executeRawUnsafe(
        'CREATE TRIGGER api349_fail BEFORE INSERT ON cash_registers FOR EACH ROW EXECUTE FUNCTION api349_fail()',
      );
      try {
        const res = await send('post', STORES, owner, { name, address: 'Calle 1' });
        expect(res.status).toBe(500);
      } finally {
        await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS api349_fail ON cash_registers');
        await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS api349_fail()');
      }

      expect(await storesNamed(name)).toEqual([]);
    });

    it('no repite el nombre dentro de la organización, pero otra sí puede usarlo', async () => {
      const body = { name: 'Repetida', address: 'Calle 1' };
      expect((await send('post', STORES, owner, body)).status).toBe(201);

      const res = await send('post', STORES, owner, body);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Ya existe una tienda con ese nombre en la organización');
      expect(await storesNamed('Repetida')).toHaveLength(1);
      expect((await send('post', STORES, betaOwner, body)).status).toBe(201);
    });

    it('responde 422 sin nombre o sin dirección', async () => {
      const res = await send('post', STORES, owner, { name: '  ' });

      expect(res.status).toBe(422);
      expect((res.body.errors as { field: string }[]).map((error) => error.field)).toEqual(['name', 'address']);
    });

    it('el administrador recibe 403 y no se crea nada', async () => {
      const res = await send('post', STORES, admin, { name: 'Del administrador', address: 'Calle 1' });

      expect(res.status).toBe(403);
      expect(await storesNamed('Del administrador')).toEqual([]);
    });
  });

  describe('PATCH /stores/{id}', () => {
    const create = async (name: string) =>
      (await send('post', STORES, owner, { name, address: 'Calle 1', saleNumberPrefix: 'FIJO' })).body.id as string;

    it('edita los datos y deja igual el prefijo y el consecutivo', async () => {
      const id = await create('Por editar');

      const res = await send('patch', STORE, owner, { name: 'Editada', phone: '300' }, id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id, name: 'Editada', phone: '300', address: 'Calle 1', saleNumberPrefix: 'FIJO' });
      expect(await db.store.findUniqueOrThrow({ where: { id } })).toMatchObject({ lastSaleNumber: 0 });
    });

    it('desactiva y reactiva la tienda', async () => {
      const id = await create('Intermitente');

      expect((await send('patch', STORE, owner, { isActive: false }, id)).body).toMatchObject({ isActive: false });
      expect((await send('patch', STORE, owner, { isActive: true }, id)).body).toMatchObject({ isActive: true });
    });

    it('no toma el nombre de otra tienda', async () => {
      const id = await create('Quiere repetir');

      const res = await send('patch', STORE, owner, { name: alpha.store.name }, id);

      expect(res.status).toBe(409);
    });

    it('sin nada que cambiar responde 422', async () => {
      expect((await send('patch', STORE, owner, {}, alpha.store.id)).status).toBe(422);
    });

    it('el administrador recibe 403; otra organización y una tienda borrada, 404', async () => {
      const deleted = await db.store.create({
        data: {
          organizationId: alpha.organization.id,
          name: 'Borrada',
          address: 'Calle 1',
          isDeleted: true,
          deletedAt: new Date(),
        },
      });

      expect((await send('patch', STORE, admin, { name: 'x' }, alpha.store.id)).status).toBe(403);
      expect((await send('patch', STORE, betaOwner, { name: 'x' }, alpha.store.id)).status).toBe(404);
      expect((await send('patch', STORE, owner, { name: 'x' }, deleted.id)).status).toBe(404);
      expect(await db.store.findUniqueOrThrow({ where: { id: alpha.store.id } })).toMatchObject({ name: alpha.store.name });
    });
  });
});
