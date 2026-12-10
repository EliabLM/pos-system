import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const CATEGORIES = '/api/v1/categories';
const BRANDS = '/api/v1/brands';

describe('categorías y marcas por HTTP', () => {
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
    const org = (tenant: Tenant) => ({ organizationId: tenant.organization.id });
    await db.category.createMany({
      data: [
        { ...org(alpha), name: 'Abarrotes' },
        { ...org(alpha), name: 'Bebidas' },
        { ...org(alpha), name: 'Carnes', isActive: false },
        { ...org(alpha), name: 'Dulces', isDeleted: true },
        { ...org(beta), name: 'Abarrotes de beta' },
      ],
    });
    await db.brand.createMany({
      data: [
        { ...org(alpha), name: 'Alpina' },
        { ...org(alpha), name: 'Béisbol' },
        { ...org(alpha), name: 'Colanta', isActive: false },
        { ...org(alpha), name: 'Dos Pinos', isDeleted: true },
        { ...org(beta), name: 'Alpina de beta' },
      ],
    });
  });
  afterAll(() => fixtures.cleanUp());

  describe.each([
    {
      path: CATEGORIES,
      label: 'categorías',
      active: ['Abarrotes', 'Bebidas'],
      inactive: ['Carnes'],
      all: ['Abarrotes', 'Bebidas', 'Carnes'],
      beta: ['Abarrotes de beta'],
      search: ['BEB', ['Bebidas']],
    },
    {
      path: BRANDS,
      label: 'marcas',
      active: ['Alpina', 'Béisbol'],
      inactive: ['Colanta'],
      all: ['Alpina', 'Béisbol', 'Colanta'],
      beta: ['Alpina de beta'],
      search: ['ALPI', ['Alpina']],
    },
  ] as const)('GET $path ($label)', ({ path, active, inactive, all, beta: betaNames, search }) => {
    it('el propietario recibe las activas de su organización, nunca las borradas', async () => {
      const res = await list(path, alpha.owner.email);

      expect(res.status).toBe(200);
      expect(names(res)).toEqual(active);
      expect(res.body.data[0]).toEqual({ id: expect.any(String), name: active[0], description: null, isActive: true });
      expect(res.body.pageInfo).toEqual({ nextCursor: null });
    });

    it('el filtro de estado trae también las inactivas', async () => {
      expect(names(await list(path, alpha.owner.email, { status: 'inactive' }))).toEqual(inactive);
      expect(names(await list(path, alpha.owner.email, { status: 'all' }))).toEqual(all);
    });

    it('el administrador solo recibe las activas, aunque pida las inactivas', async () => {
      expect(names(await list(path, alpha.admin.email))).toEqual(active);
      expect(names(await list(path, alpha.admin.email, { status: 'all' }))).toEqual(active);
    });

    it('ninguna organización ve las de otra', async () => {
      expect(names(await list(path, beta.owner.email))).toEqual(betaNames);
      expect(names(await list(path, beta.admin.email))).toEqual(betaNames);
    });

    it('busca por nombre sin distinguir mayúsculas', async () => {
      expect(names(await list(path, alpha.admin.email, { search: search[0] }))).toEqual(search[1]);
      expect(names(await list(path, alpha.admin.email, { search: 'no existe' }))).toEqual([]);
    });

    it('pagina por cursor sin repetir ni saltar', async () => {
      const first = await list(path, alpha.owner.email, { status: 'all', limit: 2 });
      expect(names(first)).toEqual(all.slice(0, 2));
      expect(first.body.pageInfo.nextCursor).toEqual(expect.any(String));

      const second = await list(path, alpha.owner.email, {
        status: 'all',
        limit: 2,
        cursor: first.body.pageInfo.nextCursor,
      });
      expect(names(second)).toEqual(all.slice(2));
      expect(second.body.pageInfo).toEqual({ nextCursor: null });
    });

    it('un cursor que no es de esta lista responde 422', async () => {
      const res = await list(path, alpha.owner.email, { cursor: 'no-es-un-cursor' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'cursor' }] });
    });

    it('un estado desconocido responde 422', async () => {
      const res = await list(path, alpha.owner.email, { status: 'borradas' });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ errors: [{ field: 'status' }] });
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(path);

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'get', path);
    });

    it('el contrato documenta la búsqueda, el estado y la paginación', () => {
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

  it('@pos/api-client lee categorías y marcas', async () => {
    const cookie = await as(alpha.admin.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    try {
      const categories = await unwrap(api.GET(CATEGORIES, { params: { query: { limit: 1 } } }));
      const brands = await unwrap(api.GET(BRANDS, { params: { query: { search: 'alpina' } } }));

      expect(categories.data.map((item) => item.name)).toEqual(['Abarrotes']);
      expect(categories.pageInfo.nextCursor).toEqual(expect.any(String));
      expect(brands.data.map((item) => item.name)).toEqual(['Alpina']);
    } finally {
      await server.close();
    }
  });
});
