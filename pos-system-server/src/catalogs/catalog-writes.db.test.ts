import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const V1 = '/api/v1';

const otherThan = (input: object, name: string, abbreviation: string) => ({
  ...input,
  name,
  ...('abbreviation' in input && { abbreviation }),
});

describe('escrituras de los catálogos por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (email: string) => {
    const cached = cookies.get(email);
    if (cached) return cached;
    const cookie = await signIn(app, email);
    cookies.set(email, cookie);
    return cookie;
  };

  const call = async (method: HttpMethod, path: string, email: string, body?: object, id = '') => {
    const pending = request(app)[method](path.replace('{id}', id)).set('cookie', await as(email));
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const namesOf = async (path: string, email: string) => {
    const res = await call('get', path, email);
    return (res.body.data as { name: string }[]).map((item) => item.name);
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
  });
  afterAll(() => fixtures.cleanUp());

  describe.each([
    {
      path: `${V1}/categories`,
      label: 'categorías',
      input: { name: 'Bebidas', description: 'Frías' },
      created: { name: 'Bebidas', description: 'Frías', isActive: true },
      duplicate: 'Ya existe una categoría con ese nombre',
      notFound: 'Categoría no encontrada',
    },
    {
      path: `${V1}/brands`,
      label: 'marcas',
      input: { name: 'Alpina' },
      created: { name: 'Alpina', description: null, isActive: true },
      duplicate: 'Ya existe una marca con ese nombre',
      notFound: 'Marca no encontrada',
    },
    {
      path: `${V1}/payment-methods`,
      label: 'medios de pago',
      input: { name: 'Nequi', type: 'TRANSFER' },
      created: { name: 'Nequi', type: 'TRANSFER', isActive: true },
      duplicate: 'Ya existe un método de pago con ese nombre',
      notFound: 'Método de pago no encontrado',
    },
    {
      path: `${V1}/sellers`,
      label: 'vendedores',
      input: { name: 'Marta' },
      created: { name: 'Marta', isActive: true, hasAccount: false },
      duplicate: 'Ya existe un vendedor con ese nombre',
      notFound: 'Vendedor no encontrado',
    },
    {
      path: `${V1}/unit-measures`,
      label: 'unidades de medida',
      input: { name: 'Docena', abbreviation: 'doc' },
      created: { name: 'Docena', abbreviation: 'doc', isActive: true },
      duplicate: 'Ya existe una unidad de medida con este nombre',
      notFound: 'Unidad de medida no encontrada',
    },
  ])('$label', ({ path, input, created, duplicate, notFound }) => {
    const item = `${path}/{id}`;
    let id: string;

    it('el propietario crea y la lista lo trae', async () => {
      const res = await call('post', path, alpha.owner.email, input);

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: expect.any(String), ...created });
      id = res.body.id;
      expect(await namesOf(path, alpha.owner.email)).toContain(input.name);
    });

    it('un nombre repetido en la organización responde 409', async () => {
      const res = await call('post', path, alpha.owner.email, input);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:conflict', detail: duplicate });
    });

    it('otra organización puede usar el mismo nombre', async () => {
      expect((await call('post', path, beta.owner.email, input)).status).toBe(201);
    });

    it('sin nombre responde 422 con el campo', async () => {
      const res = await call('post', path, alpha.owner.email, { ...input, name: '   ' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'name', message: 'El nombre es requerido' }] });
    });

    it('el propietario edita solo lo que envía', async () => {
      const res = await call('patch', item, alpha.owner.email, { name: `${input.name} 2` }, id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id, ...created, name: `${input.name} 2` });
    });

    it('desactivado, el administrador deja de verlo; reactivado, vuelve', async () => {
      const off = await call('patch', item, alpha.owner.email, { isActive: false }, id);
      expect(off.body).toMatchObject({ id, isActive: false });
      expect(await namesOf(path, alpha.admin.email)).not.toContain(`${input.name} 2`);

      const on = await call('patch', item, alpha.owner.email, { isActive: true }, id);
      expect(on.body).toMatchObject({ id, isActive: true });
      expect(await namesOf(path, alpha.admin.email)).toContain(`${input.name} 2`);
    });

    it('renombrar a un nombre que ya existe responde 409', async () => {
      const other = await call('post', path, alpha.owner.email, otherThan(input, 'Otro', 'otro'));
      expect(other.status).toBe(201);

      const res = await call('patch', item, alpha.owner.email, { name: 'Otro' }, id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ detail: duplicate });
    });

    it('un cambio vacío responde 422', async () => {
      expect((await call('patch', item, alpha.owner.email, {}, id)).status).toBe(422);
    });

    it('el administrador no puede crear ni editar', async () => {
      const post = await call('post', path, alpha.admin.email, { ...input, name: 'Del administrador' });
      const patch = await call('patch', item, alpha.admin.email, { name: 'Del administrador' }, id);

      expect([post.status, patch.status]).toEqual([403, 403]);
      expect(await namesOf(path, alpha.owner.email)).not.toContain('Del administrador');
    });

    it('otra organización no puede editarlo: 404', async () => {
      const res = await call('patch', item, beta.owner.email, { name: 'De beta' }, id);

      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ detail: notFound });
      expect(await namesOf(path, alpha.owner.email)).not.toContain('De beta');
    });

    it('un campo desconocido responde 422, al crear y al editar, y no guarda nada', async () => {
      const post = await call('post', path, alpha.owner.email, {
        ...otherThan(input, 'Con campo de más', 'cdm'),
        organizationId: beta.organization.id,
      });
      const patch = await call('patch', item, alpha.owner.email, { name: 'Editado de más', noExiste: true }, id);

      for (const res of [post, patch]) {
        expect(res.status).toBe(422);
        expect(res.body.type).toBe('urn:pos-agil:problem:validation');
      }
      const names = await namesOf(path, alpha.owner.email);
      expect(names).toContain(`${input.name} 2`);
      expect(names).not.toContain('Con campo de más');
      expect(names).not.toContain('Editado de más');
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).post(path).send(input);

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'post', path);
    });
  });

  describe('medios de pago', () => {
    it('un tipo desconocido responde 422', async () => {
      const res = await call('post', `${V1}/payment-methods`, alpha.owner.email, { name: 'Bitcoin', type: 'CRYPTO' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'type' }] });
    });
  });

  describe('vendedores', () => {
    const item = `${V1}/sellers/{id}`;

    const create = async (name: string): Promise<string> =>
      (await call('post', `${V1}/sellers`, alpha.owner.email, { name })).body.id;

    it('el propietario elimina un vendedor sin cuenta y su nombre queda libre', async () => {
      const id = await create('Fabio');

      const res = await call('delete', item, alpha.owner.email, undefined, id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id });
      expect(await namesOf(`${V1}/sellers`, alpha.owner.email)).not.toContain('Fabio');
      expect((await call('delete', item, alpha.owner.email, undefined, id)).status).toBe(404);
      expect(await db.seller.findUniqueOrThrow({ where: { id } })).toMatchObject({ isDeleted: true });
      expect(await db.auditLog.findFirst({ where: { targetType: 'seller', targetId: id }, orderBy: { sequence: 'desc' } })).toMatchObject({
        actorUserId: alpha.owner.id,
        metadata: { event: 'seller.deleted', channel: 'APP' },
      });
      await create('Fabio');
    });

    it('ni el administrador ni otra organización lo eliminan', async () => {
      const id = await create('Yolanda');

      expect((await call('delete', item, alpha.admin.email, undefined, id)).status).toBe(403);
      expect((await call('delete', item, beta.owner.email, undefined, id)).status).toBe(404);
      expect(await namesOf(`${V1}/sellers`, alpha.owner.email)).toContain('Yolanda');
    });

    it('el vendedor de una cuenta no se elimina: 403', async () => {
      const own = await db.seller.findFirstOrThrow({
        where: { organizationId: alpha.organization.id, userId: alpha.admin.id },
      });

      const res = await call('delete', item, alpha.owner.email, undefined, own.id);

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ detail: 'Los vendedores vinculados a una cuenta se administran desde Usuarios' });
    });

    it('la lista dice cuáles tienen cuenta', async () => {
      const id = await create('Sin cuenta');
      const own = await db.seller.findFirstOrThrow({
        where: { organizationId: alpha.organization.id, userId: alpha.admin.id },
      });

      const res = await request(app)
        .get(`${V1}/sellers`)
        .query({ status: 'all', limit: 100 })
        .set('cookie', await as(alpha.owner.email));

      const accounts = new Map(
        (res.body.data as { id: string; hasAccount: boolean }[]).map((row) => [row.id, row.hasAccount]),
      );
      expect(accounts.get(id)).toBe(false);
      expect(accounts.get(own.id)).toBe(true);
    });

    it('el vendedor de una cuenta no se edita aquí: 403', async () => {
      const own = await db.seller.findFirstOrThrow({
        where: { organizationId: alpha.organization.id, userId: alpha.admin.id },
      });

      const res = await call('patch', item, alpha.owner.email, { isActive: false }, own.id);

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ detail: 'Los vendedores vinculados a una cuenta se administran desde Usuarios' });
    });

    it('el vendedor de una cuenta dada de baja no se lista (#90)', async () => {
      const gone = await fixtures.createUser('alfa-baja');
      await db.user.update({ where: { id: gone.id }, data: { isDeleted: true, deletedAt: new Date() } });
      await db.seller.deleteMany({ where: { userId: gone.id } });
      await db.seller.create({
        data: { organizationId: alpha.organization.id, userId: gone.id, name: 'Cuenta de baja', isActive: false },
      });

      const res = await request(app)
        .get(`${V1}/sellers`)
        .query({ status: 'all', limit: 100 })
        .set('cookie', await as(alpha.owner.email));

      expect(res.status).toBe(200);
      expect((res.body.data as { name: string }[]).map((seller) => seller.name)).not.toContain('Cuenta de baja');
    });
  });

  describe.each([
    { path: `${V1}/categories`, label: 'una categoría', event: 'category.deleted', input: { name: 'Para borrar' }, notFound: 'Categoría no encontrada' },
    { path: `${V1}/brands`, label: 'una marca', event: 'brand.deleted', input: { name: 'Para borrar' }, notFound: 'Marca no encontrada' },
    {
      path: `${V1}/payment-methods`,
      label: 'un medio de pago', event: 'payment_method.deleted',
      input: { name: 'Para borrar', type: 'OTHER' },
      notFound: 'Método de pago no encontrado',
    },
  ])('eliminar $label', ({ path, input, notFound, event }) => {
    const item = `${path}/{id}`;

    it('el propietario elimina, sale de la lista y su nombre queda libre', async () => {
      const { id } = (await call('post', path, alpha.owner.email, input)).body;

      const res = await call('delete', item, alpha.owner.email, undefined, id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id });
      const logs = await db.auditLog.findMany({ where: { targetId: id }, select: { metadata: true } });
      expect(logs.map(({ metadata }) => metadata)).toContainEqual(expect.objectContaining({ event }));
      expect(await namesOf(path, alpha.owner.email)).not.toContain('Para borrar');
      const again = await call('delete', item, alpha.owner.email, undefined, id);
      expect(again.status).toBe(404);
      expect(again.body).toMatchObject({ detail: notFound });
    });

    it('ni el administrador ni otra organización lo eliminan', async () => {
      const { id } = (await call('post', path, alpha.owner.email, { ...input, name: 'Se queda' })).body;

      expect((await call('delete', item, alpha.admin.email, undefined, id)).status).toBe(403);
      expect((await call('delete', item, beta.owner.email, undefined, id)).status).toBe(404);
      expect(await namesOf(path, alpha.owner.email)).toContain('Se queda');
    });
  });

  describe('unidades de medida', () => {
    const path = `${V1}/unit-measures`;
    const item = `${path}/{id}`;

    const create = async (name: string, abbreviation: string) => {
      const res = await call('post', path, alpha.owner.email, { name, abbreviation });
      expect(res.status).toBe(201);
      return res.body.id as string;
    };

    it('una abreviación repetida responde 409, al crear y al editar', async () => {
      await create('Kilogramo', 'kg');
      const other = await create('Gramo', 'g');

      const post = await call('post', path, alpha.owner.email, { name: 'Kilo', abbreviation: 'kg' });
      const patch = await call('patch', item, alpha.owner.email, { abbreviation: 'kg' }, other);

      for (const res of [post, patch]) {
        expect(res.status).toBe(409);
        expect(res.body.detail).toMatch(/^Ya existe una unidad de medida con (esta|este) abreviación$/);
      }
    });

    it('sin abreviación responde 422', async () => {
      const res = await call('post', path, alpha.owner.email, { name: 'Litro', abbreviation: ' ' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'abbreviation' }] });
    });

    it('el administrador lee solo las activas; busca y pagina como los demás catálogos', async () => {
      await call('patch', item, alpha.owner.email, { isActive: false }, await create('Arroba', '@'));

      const owner = await request(app)
        .get(path)
        .query({ status: 'inactive' })
        .set('cookie', await as(alpha.owner.email));
      const admin = await request(app)
        .get(path)
        .query({ status: 'all', search: 'arroba' })
        .set('cookie', await as(alpha.admin.email));
      const first = await request(app)
        .get(path)
        .query({ limit: 1 })
        .set('cookie', await as(alpha.admin.email));

      expect(owner.body.data).toEqual([
        { id: expect.any(String), name: 'Arroba', abbreviation: '@', isActive: false, productCount: 0 },
      ]);
      expect(admin.body.data).toEqual([]);
      expect(first.body.data).toHaveLength(1);
      expect(first.body.pageInfo.nextCursor).toEqual(expect.any(String));
    });

    it('el propietario elimina una unidad sin productos y su nombre queda libre', async () => {
      const id = await create('Metro', 'm');

      const res = await call('delete', item, alpha.owner.email, undefined, id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id });
      expect(await namesOf(path, alpha.owner.email)).not.toContain('Metro');
      expect((await call('delete', item, alpha.owner.email, undefined, id)).status).toBe(404);
      await create('Metro', 'm');
    });

    it('la lista dice cuántos productos usan cada una, sin contar los borrados', async () => {
      const id = await create('Bulto', 'blt');
      const product = { organizationId: alpha.organization.id, unitMeasureId: id, salePrice: 1, costPrice: 1 };
      await db.product.create({ data: { ...product, name: 'Panela' } });
      await db.product.create({ data: { ...product, name: 'Sal', isDeleted: true } });

      const res = await call('get', path, alpha.owner.email);

      expect(res.body.data).toContainEqual({ id, name: 'Bulto', abbreviation: 'blt', isActive: true, productCount: 1 });
    });

    it('una unidad usada por productos no se elimina: 409', async () => {
      const id = await create('Caja', 'cj');
      await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Leche', unitMeasureId: id, salePrice: 1, costPrice: 1 },
      });

      const res = await call('delete', item, alpha.owner.email, undefined, id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        detail: 'No se puede eliminar la unidad de medida porque está siendo usada por 1 producto(s)',
      });
    });

    it('ni el administrador ni otra organización la eliminan', async () => {
      const id = await create('Paquete', 'paq');

      expect((await call('delete', item, alpha.admin.email, undefined, id)).status).toBe(403);
      expect((await call('delete', item, beta.owner.email, undefined, id)).status).toBe(404);
      expect(await namesOf(path, alpha.owner.email)).toContain('Paquete');
    });
  });

  it('@pos/api-client crea, edita y elimina', async () => {
    const cookie = await as(alpha.owner.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    try {
      const category = await unwrap(api.POST(`${V1}/categories`, { body: { name: 'Del cliente' } }));
      const brand = await unwrap(api.POST(`${V1}/brands`, { body: { name: 'Del cliente' } }));
      const method = await unwrap(api.POST(`${V1}/payment-methods`, { body: { name: 'Del cliente', type: 'CARD' } }));
      const seller = await unwrap(api.POST(`${V1}/sellers`, { body: { name: 'Del cliente' } }));
      const unit = await unwrap(api.POST(`${V1}/unit-measures`, { body: { name: 'Del cliente', abbreviation: 'dc' } }));

      const byId = (id: string) => ({ params: { path: { id } }, body: { isActive: false } });
      const edited = [
        await unwrap(api.PATCH(`${V1}/categories/{id}`, byId(category.id))),
        await unwrap(api.PATCH(`${V1}/brands/{id}`, byId(brand.id))),
        await unwrap(api.PATCH(`${V1}/payment-methods/{id}`, byId(method.id))),
        await unwrap(api.PATCH(`${V1}/sellers/{id}`, byId(seller.id))),
        await unwrap(api.PATCH(`${V1}/unit-measures/{id}`, byId(unit.id))),
      ];
      const removed = await unwrap(api.DELETE(`${V1}/unit-measures/{id}`, { params: { path: { id: unit.id } } }));
      const sold = await unwrap(api.DELETE(`${V1}/sellers/{id}`, { params: { path: { id: seller.id } } }));
      const units = await unwrap(api.GET(`${V1}/unit-measures`, { params: { query: { status: 'all' } } }));

      expect(edited.map((item) => item.isActive)).toEqual([false, false, false, false, false]);
      expect(removed).toEqual({ id: unit.id });
      expect(sold).toEqual({ id: seller.id });
      expect(units.data.map((item) => item.name)).not.toContain('Del cliente');
    } finally {
      await server.close();
    }
  });
});
