import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const WEB_URL = 'https://pos.example.test';
const PATH = '/api/v1/products';

describe('GET /api/v1/products', () => {
  const app = createApp({ webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  /** A product of `tenant`, written as superuser. */
  async function product(
    tenant: Tenant,
    name: string,
    fields: Partial<{
      sku: string;
      barcode: string;
      image: string;
      isActive: boolean;
      isDeleted: boolean;
      costPrice: number;
      salePrice: number;
      currentStock: number;
      minStock: number;
    }> = {},
  ) {
    return fixtures.db.product.create({
      data: { organizationId: tenant.organization.id, name, costPrice: 1000, salePrice: 2500, ...fields },
      select: { id: true },
    });
  }

  const as = async (email: string) => {
    const cached = cookies.get(email);
    if (cached) return cached;
    const cookie = await signIn(app, email);
    cookies.set(email, cookie);
    return cookie;
  };

  const list = async (email: string, query: Record<string, string | number> = {}) => {
    const res = await request(app)
      .get(PATH)
      .query(query)
      .set('cookie', await as(email));
    assertMatchesContract(contract, res, 'get', PATH);
    return res;
  };

  const names = (res: request.Response) => (res.body.data as { name: string }[]).map((item) => item.name);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    await product(alpha, 'Arroz', {
      sku: 'ARZ-500',
      barcode: '7701234000017',
      image: '/api/images/org/products/arroz.webp',
      costPrice: 1800,
      salePrice: 2400.5,
      currentStock: 3,
      minStock: 5,
    });
    await product(alpha, 'Café', { sku: 'CAF-250', barcode: '7709876000025' });
    await product(alpha, 'Leche', { isActive: false });
    await product(alpha, 'Panela', { isDeleted: true });
    await product(beta, 'Arroz de beta', { sku: 'ARZ-500' });
  });
  afterAll(() => fixtures.cleanUp());

  it('el propietario recibe los productos activos de su organización, con costo', async () => {
    const res = await list(alpha.owner.email);

    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Arroz', 'Café']);
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      name: 'Arroz',
      sku: 'ARZ-500',
      barcode: '7701234000017',
      salePrice: 2400.5,
      costPrice: 1800,
      currentStock: 3,
      minStock: 5,
      isActive: true,
      imageUrl: `${WEB_URL}/api/images/org/products/arroz.webp`,
    });
    expect(res.body.pageInfo).toEqual({ nextCursor: null });
  });

  it('el administrador no recibe el costo', async () => {
    const res = await list(alpha.admin.email);

    expect(names(res)).toEqual(['Arroz', 'Café']);
    for (const item of res.body.data) expect(item).not.toHaveProperty('costPrice');
  });

  it('sin imagen el campo viene vacío', async () => {
    const res = await list(alpha.owner.email, { search: 'Café' });

    expect(res.body.data).toEqual([expect.objectContaining({ name: 'Café', imageUrl: null })]);
  });

  it('ninguna organización ve productos de otra', async () => {
    expect(names(await list(beta.owner.email))).toEqual(['Arroz de beta']);
    expect(names(await list(beta.admin.email))).toEqual(['Arroz de beta']);
  });

  it('el filtro de estado trae también los inactivos, nunca los borrados', async () => {
    expect(names(await list(alpha.owner.email, { status: 'inactive' }))).toEqual(['Leche']);
    expect(names(await list(alpha.owner.email, { status: 'all' }))).toEqual(['Arroz', 'Café', 'Leche']);
  });

  it('el administrador solo recibe activos, aunque pida los inactivos', async () => {
    expect(names(await list(alpha.admin.email, { status: 'all' }))).toEqual(['Arroz', 'Café']);
  });

  it('busca por nombre, SKU y código de barras, sin distinguir mayúsculas', async () => {
    expect(names(await list(alpha.admin.email, { search: 'caf' }))).toEqual(['Café']);
    expect(names(await list(alpha.admin.email, { search: 'arz-5' }))).toEqual(['Arroz']);
    expect(names(await list(alpha.admin.email, { search: '9876000' }))).toEqual(['Café']);
    expect(names(await list(alpha.admin.email, { search: 'no existe' }))).toEqual([]);
  });

  it('la paginación por cursor recorre toda la lista sin repetir ni saltar', async () => {
    const gamma = await fixtures.createTenant('gamma');
    // Same names on purpose: the order must still be total.
    const created = await Promise.all(
      Array.from({ length: 7 }, (_, index) => product(gamma, index < 4 ? 'Igual' : `Producto ${index}`)),
    );

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await list(gamma.admin.email, { limit: 3, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      seen.push(...(res.body.data as { id: string }[]).map((item) => item.id));
      cursor = res.body.pageInfo.nextCursor as string | null;
      pages += 1;
    } while (cursor);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(7);
    expect([...seen].sort()).toEqual(created.map((item) => item.id).sort());
  });

  it('un cursor que no es de esta lista responde 422', async () => {
    const res = await list(alpha.owner.email, { cursor: 'no-es-un-cursor' });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ errors: [{ field: 'cursor' }] });
  });

  it('un estado desconocido responde 422', async () => {
    const res = await list(alpha.owner.email, { status: 'borrados' });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ errors: [{ field: 'status' }] });
  });

  it('sin sesión responde 401', async () => {
    const res = await request(app).get(PATH);

    expect(res.status).toBe(401);
    assertMatchesContract(contract, res, 'get', PATH);
  });

  it('el contrato documenta la búsqueda y el filtro de estado', () => {
    const parameters = contract.paths[PATH]?.get?.parameters ?? [];

    expect(parameters).toEqual(
      expect.arrayContaining([
        { $ref: '#/components/parameters/Cursor' },
        { $ref: '#/components/parameters/Limit' },
        expect.objectContaining({ name: 'search', in: 'query', required: false }),
        expect.objectContaining({
          name: 'status',
          in: 'query',
          required: false,
          schema: expect.objectContaining({ enum: ['active', 'inactive', 'all'], default: 'active' }),
        }),
      ]),
    );
  });

  it('@pos/api-client lee la lista con su búsqueda', async () => {
    const cookie = await as(alpha.admin.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    const page = await unwrap(api.GET(PATH, { params: { query: { search: 'arroz', limit: 10 } } })).finally(
      server.close,
    );

    expect(page.data.map((item) => item.name)).toEqual(['Arroz']);
  });
});

describe('GET /api/v1/products/{id}', () => {
  const app = createApp({ webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  const TEMPLATE = '/api/v1/products/{id}';
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let arroz: string;
  let sinNada: string;
  let inactivo: string;
  let borrado: string;
  let deBeta: string;
  const cookies = new Map<string, string>();

  const as = async (email: string) => {
    const cached = cookies.get(email);
    if (cached) return cached;
    const cookie = await signIn(app, email);
    cookies.set(email, cookie);
    return cookie;
  };

  const detail = async (email: string, id: string) => {
    const res = await request(app)
      .get(`/api/v1/products/${id}`)
      .set('cookie', await as(email));
    assertMatchesContract(contract, res, 'get', TEMPLATE);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-detalle');
    beta = await fixtures.createTenant('beta-detalle');
    const org = alpha.organization.id;
    const category = await fixtures.db.category.create({ data: { organizationId: org, name: 'Despensa' } });
    const brand = await fixtures.db.brand.create({ data: { organizationId: org, name: 'La Granja' } });
    const unit = await fixtures.db.unitMeasure.create({
      data: { organizationId: org, name: 'Kilogramo', abbreviation: 'kg' },
    });
    const base = { costPrice: 1800, salePrice: 2400.5 };
    arroz = (
      await fixtures.db.product.create({
        data: {
          organizationId: org,
          name: 'Arroz',
          description: 'Arroz blanco de 500 g',
          sku: 'ARZ-500',
          barcode: '7701234000017',
          image: '/api/images/org/products/arroz.webp',
          categoryId: category.id,
          brandId: brand.id,
          unitMeasureId: unit.id,
          currentStock: 3,
          minStock: 5,
          ...base,
        },
      })
    ).id;
    sinNada = (await fixtures.db.product.create({ data: { organizationId: org, name: 'Suelto', ...base } })).id;
    inactivo = (await fixtures.db.product.create({ data: { organizationId: org, name: 'Leche', isActive: false, ...base } })).id;
    borrado = (await fixtures.db.product.create({ data: { organizationId: org, name: 'Panela', isDeleted: true, ...base } })).id;
    deBeta = (await fixtures.db.product.create({ data: { organizationId: beta.organization.id, name: 'Arroz de beta', ...base } })).id;
  });
  afterAll(() => fixtures.cleanUp());

  it('el propietario recibe el detalle completo, con costo', async () => {
    const res = await detail(alpha.owner.email, arroz);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: arroz,
      name: 'Arroz',
      description: 'Arroz blanco de 500 g',
      sku: 'ARZ-500',
      barcode: '7701234000017',
      salePrice: 2400.5,
      costPrice: 1800,
      currentStock: 3,
      minStock: 5,
      isActive: true,
      imageUrl: `${WEB_URL}/api/images/org/products/arroz.webp`,
      category: { id: expect.any(String), name: 'Despensa' },
      brand: { id: expect.any(String), name: 'La Granja' },
      unitMeasure: { id: expect.any(String), name: 'Kilogramo', abbreviation: 'kg' },
    });
  });

  it('el administrador recibe el detalle sin el costo', async () => {
    const res = await detail(alpha.admin.email, arroz);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: arroz, name: 'Arroz', salePrice: 2400.5, category: { name: 'Despensa' } });
    expect(res.body).not.toHaveProperty('costPrice');
  });

  it('un producto sin imagen, categoría, marca ni unidad los trae vacíos', async () => {
    const res = await detail(alpha.owner.email, sinNada);

    expect(res.body).toMatchObject({
      sku: null,
      barcode: null,
      description: null,
      imageUrl: null,
      category: null,
      brand: null,
      unitMeasure: null,
    });
  });

  it('un producto de otra organización responde 404, también al propietario', async () => {
    for (const email of [alpha.owner.email, alpha.admin.email]) {
      const res = await detail(email, deBeta);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:not-found', status: 404 });
    }
    expect((await detail(beta.owner.email, arroz)).status).toBe(404);
  });

  it('un producto borrado responde 404', async () => {
    expect((await detail(alpha.owner.email, borrado)).status).toBe(404);
  });

  it('un producto inactivo lo ve el propietario, no el administrador', async () => {
    const owner = await detail(alpha.owner.email, inactivo);
    expect(owner.status).toBe(200);
    expect(owner.body).toMatchObject({ name: 'Leche', isActive: false });
    expect((await detail(alpha.admin.email, inactivo)).status).toBe(404);
  });

  it('un identificador que no es un UUID responde 422', async () => {
    const res = await detail(alpha.owner.email, 'no-es-un-uuid');

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ errors: [{ field: 'id' }] });
  });

  it('sin sesión responde 401', async () => {
    const res = await request(app).get(`/api/v1/products/${arroz}`);

    expect(res.status).toBe(401);
    assertMatchesContract(contract, res, 'get', TEMPLATE);
  });

  it('el contrato documenta el parámetro de ruta y el 404', () => {
    const operation = contract.paths[TEMPLATE]?.get;

    expect(operation?.operationId).toBe('getProduct');
    expect(operation?.parameters).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);
    expect(Object.keys(operation?.responses ?? {})).toEqual(expect.arrayContaining(['200', '401', '404', '422']));
  });

  it('@pos/api-client lee el detalle', async () => {
    const cookie = await as(alpha.owner.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    const product = await unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id: arroz } } })).finally(
      server.close,
    );

    expect(product).toMatchObject({ name: 'Arroz', costPrice: 1800, unitMeasure: { abbreviation: 'kg' } });
  });
});
