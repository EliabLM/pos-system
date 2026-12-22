import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const PAYMENT_METHODS = '/api/v1/payment-methods';
const SELLERS = '/api/v1/sellers';
const STORES = '/api/v1/stores';
const CASH_REGISTERS = '/api/v1/cash-registers';

describe('catálogos de venta por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaSecondStore: { id: string };
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (email: string) => {
    const cached = cookies.get(email);
    if (cached) return cached;
    const cookie = await signIn(app, email);
    cookies.set(email, cookie);
    return cookie;
  };

  const list = async (path: string, email: string, query: Record<string, string | number> = {}) => {
    const res = await request(app)
      .get(path)
      .query(query)
      .set('cookie', await as(email));
    assertMatchesContract(contract, res, 'get', path);
    return res;
  };

  const names = (res: request.Response) => (res.body.data as { name: string }[]).map((item) => item.name);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    alphaSecondStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda alfa 2', address: 'Calle 2' },
      select: { id: true },
    });
    const closedStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda cerrada', address: 'Calle 3', isActive: false },
      select: { id: true },
    });
    await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda borrada', address: 'Calle 4', isDeleted: true },
    });

    const org = (tenant: Tenant) => ({ organizationId: tenant.organization.id });
    await db.paymentMethod.createMany({
      data: [
        { ...org(alpha), name: 'Efectivo', type: 'CASH' },
        { ...org(alpha), name: 'Nequi', type: 'TRANSFER' },
        { ...org(alpha), name: 'Cheque', type: 'CHECK', isActive: false },
        { ...org(alpha), name: 'Bono', type: 'OTHER', isDeleted: true },
        { ...org(beta), name: 'Efectivo de beta', type: 'CASH' },
      ],
    });
    await db.seller.createMany({
      data: [
        { ...org(alpha), name: 'Ana' },
        { ...org(alpha), name: 'Beto' },
        { ...org(alpha), name: 'Carla', isActive: false },
        { ...org(alpha), name: 'Dario', isDeleted: true },
        { ...org(beta), name: 'Ana de beta' },
      ],
    });
    await db.cashRegister.createMany({
      data: [
        { ...org(alpha), storeId: alpha.store.id, name: 'Caja principal' },
        { ...org(alpha), storeId: alpha.store.id, name: 'Caja vieja', isActive: false },
        { ...org(alpha), storeId: alpha.store.id, name: 'Caja borrada', isDeleted: true },
        { ...org(alpha), storeId: alphaSecondStore.id, name: 'Caja de la tienda 2' },
        { ...org(alpha), storeId: closedStore.id, name: 'Caja de tienda inactiva' },
        { ...org(beta), storeId: beta.store.id, name: 'Caja de beta' },
      ],
    });
  });
  afterAll(() => fixtures.cleanUp());

  describe.each([
    {
      path: PAYMENT_METHODS,
      label: 'medios de pago',
      active: ['Efectivo', 'Nequi'],
      inactive: ['Cheque'],
      all: ['Cheque', 'Efectivo', 'Nequi'],
      beta: ['Efectivo de beta'],
      search: ['nequ', ['Nequi']],
    },
    {
      path: SELLERS,
      label: 'vendedores',
      active: ['Ana', 'Beto', 'Prueba alfa-administrador', 'Prueba alfa-propietario'],
      inactive: ['Carla'],
      all: ['Ana', 'Beto', 'Carla', 'Prueba alfa-administrador', 'Prueba alfa-propietario'],
      beta: ['Ana de beta', 'Prueba beta-administrador', 'Prueba beta-propietario'],
      search: ['bet', ['Beto']],
    },
  ] as const)('GET $path ($label)', ({ path, active, inactive, all, beta: betaNames, search }) => {
    it('el propietario recibe los activos de su organización, nunca los borrados', async () => {
      const res = await list(path, alpha.owner.email);

      expect(res.status).toBe(200);
      expect(names(res)).toEqual(active);
      expect(res.body.pageInfo).toEqual({ nextCursor: null });
    });

    it('el filtro de estado trae también los inactivos', async () => {
      expect(names(await list(path, alpha.owner.email, { status: 'inactive' }))).toEqual(inactive);
      expect(names(await list(path, alpha.owner.email, { status: 'all' }))).toEqual(all);
    });

    it('el administrador solo recibe activos, aunque pida los inactivos', async () => {
      expect(names(await list(path, alpha.admin.email, { status: 'all' }))).toEqual(active);
    });

    it('ninguna organización ve las de otra', async () => {
      expect(names(await list(path, beta.owner.email))).toEqual(betaNames);
      expect(names(await list(path, beta.admin.email))).toEqual(betaNames);
    });

    it('busca por nombre sin distinguir mayúsculas', async () => {
      expect(names(await list(path, alpha.admin.email, { search: search[0].toUpperCase() }))).toEqual(search[1]);
      expect(names(await list(path, alpha.admin.email, { search: 'no existe' }))).toEqual([]);
    });

    it('un cursor que no es de esta lista responde 422', async () => {
      const res = await list(path, alpha.owner.email, { cursor: 'no-es-un-cursor' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'cursor' }] });
    });

    it('un estado desconocido responde 422', async () => {
      const res = await list(path, alpha.owner.email, { status: 'borrados' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'status' }] });
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(path);

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'get', path);
    });

    it('el contrato documenta la búsqueda y el filtro de estado', () => {
      expect(contract.paths[path]?.get?.parameters).toEqual(
        expect.arrayContaining([
          { $ref: '#/components/parameters/Cursor' },
          { $ref: '#/components/parameters/Limit' },
          expect.objectContaining({ name: 'search', in: 'query', required: false }),
          expect.objectContaining({
            name: 'status',
            in: 'query',
            schema: expect.objectContaining({ enum: ['active', 'inactive', 'all'], default: 'active' }),
          }),
        ]),
      );
    });
  });

  it('un medio de pago trae su tipo', async () => {
    const res = await list(PAYMENT_METHODS, alpha.admin.email, { search: 'nequi' });

    expect(res.body.data).toEqual([{ id: expect.any(String), name: 'Nequi', type: 'TRANSFER', isActive: true }]);
  });

  it('un vendedor trae su nombre', async () => {
    const res = await list(SELLERS, alpha.admin.email, { search: 'ana' });

    expect(res.body.data).toEqual([{ id: expect.any(String), name: 'Ana', isActive: true, hasAccount: false }]);
  });

  describe('tiendas', () => {
    it('el propietario recibe todas las activas de la organización', async () => {
      const res = await list(STORES, alpha.owner.email);

      expect(names(res)).toEqual(['Tienda alfa', 'Tienda alfa 2']);
      expect(res.body.data[0]).toEqual({
        id: alpha.store.id,
        name: 'Tienda alfa',
        address: 'Calle 1',
        city: null,
        department: null,
        phone: null,
        isActive: true,
        description: null,
        saleNumberPrefix: expect.any(String),
        lastSaleNumber: 0,
      });
    });

    it('el propietario filtra por estado, sin ver las borradas', async () => {
      expect(names(await list(STORES, alpha.owner.email, { status: 'inactive' }))).toEqual(['Tienda cerrada']);
      expect(names(await list(STORES, alpha.owner.email, { status: 'all' }))).toEqual([
        'Tienda alfa',
        'Tienda alfa 2',
        'Tienda cerrada',
      ]);
    });

    it('el administrador recibe solo su tienda', async () => {
      const res = await list(STORES, alpha.admin.email, { status: 'all' });

      expect(res.body.data.map((item: { id: string }) => item.id)).toEqual([alpha.store.id]);
    });

    it('ninguna organización ve las tiendas de otra', async () => {
      expect(names(await list(STORES, beta.owner.email))).toEqual(['Tienda beta']);
      expect(names(await list(STORES, beta.admin.email))).toEqual(['Tienda beta']);
    });

    it('un administrador sin tienda asignada no recibe ninguna', async () => {
      const gamma = await fixtures.createTenant('gamma');
      await db.membership.updateMany({ where: { userId: gamma.admin.id }, data: { defaultStoreId: null } });

      expect(names(await list(STORES, gamma.admin.email))).toEqual([]);
    });

    it('busca por nombre y pagina por cursor', async () => {
      expect(names(await list(STORES, alpha.owner.email, { search: 'ALFA 2' }))).toEqual(['Tienda alfa 2']);

      const first = await list(STORES, alpha.owner.email, { limit: 1 });
      expect(names(first)).toEqual(['Tienda alfa']);
      const second = await list(STORES, alpha.owner.email, { limit: 1, cursor: first.body.pageInfo.nextCursor });
      expect(names(second)).toEqual(['Tienda alfa 2']);
      expect(second.body.pageInfo).toEqual({ nextCursor: null });
    });
  });

  describe('cajas', () => {
    it('el propietario recibe las cajas activas de todas las tiendas', async () => {
      const res = await list(CASH_REGISTERS, alpha.owner.email);

      expect(names(res)).toEqual(['Caja de la tienda 2', 'Caja principal']);
      expect(res.body.data[1]).toEqual({
        id: expect.any(String),
        name: 'Caja principal',
        storeId: alpha.store.id,
        storeName: 'Tienda alfa',
        isActive: true,
      });
    });

    it('las cajas de una tienda inactiva no cuentan como activas, ni para su administrador', async () => {
      const zeta = await fixtures.createTenant('zeta');
      await db.cashRegister.create({
        data: { organizationId: zeta.organization.id, storeId: zeta.store.id, name: 'Caja zeta' },
      });
      await as(zeta.admin.email);
      await db.store.update({ where: { id: zeta.store.id }, data: { isActive: false } });

      expect(names(await list(CASH_REGISTERS, zeta.owner.email))).toEqual([]);
      expect(names(await list(CASH_REGISTERS, zeta.admin.email))).toEqual([]);
      expect(names(await list(CASH_REGISTERS, zeta.owner.email, { status: 'inactive' }))).toEqual(['Caja zeta']);
      expect(names(await list(CASH_REGISTERS, zeta.owner.email, { status: 'all' }))).toEqual(['Caja zeta']);
    });

    it('el administrador recibe las cajas activas de su tienda si no pide estado', async () => {
      const res = await list(CASH_REGISTERS, alpha.admin.email);

      expect(names(res)).toEqual(['Caja principal']);
    });

    it('el administrador puede pedir también las inactivas de su tienda, como en la web', async () => {
      expect(names(await list(CASH_REGISTERS, alpha.admin.email, { status: 'all' }))).toEqual([
        'Caja principal',
        'Caja vieja',
      ]);
      expect(names(await list(CASH_REGISTERS, alpha.admin.email, { status: 'inactive' }))).toEqual(['Caja vieja']);
    });

    it('el filtro de estado del propietario trae las inactivas, nunca las borradas', async () => {
      expect(names(await list(CASH_REGISTERS, alpha.owner.email, { status: 'inactive' }))).toEqual([
        'Caja de tienda inactiva',
        'Caja vieja',
      ]);
      expect(names(await list(CASH_REGISTERS, alpha.owner.email, { status: 'all' }))).toEqual([
        'Caja de la tienda 2',
        'Caja de tienda inactiva',
        'Caja principal',
        'Caja vieja',
      ]);
    });

    it('el propietario filtra por tienda', async () => {
      const res = await list(CASH_REGISTERS, alpha.owner.email, { storeId: alphaSecondStore.id });

      expect(names(res)).toEqual(['Caja de la tienda 2']);
    });

    it('un administrador no sale de su tienda con storeId', async () => {
      const res = await list(CASH_REGISTERS, alpha.admin.email, { storeId: alphaSecondStore.id });

      expect(names(res)).toEqual(['Caja principal']);
    });

    it('ninguna organización ve las cajas de otra', async () => {
      expect(names(await list(CASH_REGISTERS, beta.owner.email))).toEqual(['Caja de beta']);
      expect(names(await list(CASH_REGISTERS, beta.admin.email))).toEqual(['Caja de beta']);
      expect(names(await list(CASH_REGISTERS, beta.owner.email, { storeId: alpha.store.id }))).toEqual([]);
    });

    it('un administrador sin tienda asignada no recibe ninguna', async () => {
      const delta = await fixtures.createTenant('delta');
      await db.cashRegister.create({
        data: { organizationId: delta.organization.id, storeId: delta.store.id, name: 'Caja delta' },
      });
      await db.membership.updateMany({ where: { userId: delta.admin.id }, data: { defaultStoreId: null } });

      expect(names(await list(CASH_REGISTERS, delta.admin.email))).toEqual([]);
    });

    it('un storeId que no es un id responde 422', async () => {
      const res = await list(CASH_REGISTERS, alpha.owner.email, { storeId: 'no-es-un-id' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'storeId' }] });
    });

    it('busca por nombre y pagina por cursor', async () => {
      expect(names(await list(CASH_REGISTERS, alpha.owner.email, { search: 'PRINCIPAL' }))).toEqual(['Caja principal']);

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res = await list(CASH_REGISTERS, alpha.owner.email, { status: 'all', limit: 2, ...(cursor ? { cursor } : {}) });
        seen.push(...names(res));
        cursor = res.body.pageInfo.nextCursor as string | null;
        pages += 1;
      } while (cursor);
      expect(pages).toBe(2);
      expect(seen).toEqual(['Caja de la tienda 2', 'Caja de tienda inactiva', 'Caja principal', 'Caja vieja']);
    });

    it('el contrato documenta storeId', () => {
      expect(contract.paths[CASH_REGISTERS]?.get?.parameters).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'storeId', in: 'query', required: false })]),
      );
    });
  });

  describe('GET /sellers/me', () => {
    it('devuelve el vendedor propio de quien tiene la sesión', async () => {
      const res = await list(`${SELLERS}/me`, alpha.admin.email);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: expect.any(String), name: 'Prueba alfa-administrador', isActive: true, hasAccount: true });
    });

    it('404 si el vendedor propio está desactivado', async () => {
      await db.seller.updateMany({ where: { userId: alpha.admin.id }, data: { isActive: false } });
      try {
        const res = await list(`${SELLERS}/me`, alpha.admin.email);

        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Tu usuario no tiene un vendedor propio. Pide al propietario que lo cree');
      } finally {
        await db.seller.updateMany({ where: { userId: alpha.admin.id }, data: { isActive: true } });
      }
    });
  });

  it('la paginación por cursor recorre toda la lista sin repetir ni saltar', async () => {
    const epsilon = await fixtures.createTenant('epsilon');
    const created = await Promise.all(
      Array.from({ length: 7 }, (_, index) =>
        db.seller.create({
          data: { organizationId: epsilon.organization.id, name: `Vendedor ${index}` },
          select: { id: true },
        }),
      ),
    );

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await list(SELLERS, epsilon.admin.email, { limit: 3, ...(cursor ? { cursor } : {}) });
      seen.push(...(res.body.data as { id: string }[]).map((item) => item.id));
      cursor = res.body.pageInfo.nextCursor as string | null;
      pages += 1;
    } while (cursor);

    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(created.length + 1);
    expect(seen).toEqual(expect.arrayContaining(created.map((item) => item.id)));
  });

  it('@pos/api-client lee los cuatro catálogos', async () => {
    const cookie = await as(alpha.admin.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    try {
      const methods = await unwrap(api.GET(PAYMENT_METHODS, { params: { query: { search: 'nequi' } } }));
      const sellers = await unwrap(api.GET(SELLERS, { params: { query: { limit: 1 } } }));
      const stores = await unwrap(api.GET(STORES));
      const registers = await unwrap(api.GET(CASH_REGISTERS));

      expect(methods.data[0]?.type).toBe('TRANSFER');
      expect(sellers.pageInfo.nextCursor).toEqual(expect.any(String));
      expect(stores.data.map((item) => item.id)).toEqual([alpha.store.id]);
      expect(registers.data[0]?.storeName).toBe('Tienda alfa');
    } finally {
      await server.close();
    }
  });
});
