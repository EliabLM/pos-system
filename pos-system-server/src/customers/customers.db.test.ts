import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const PATH = '/api/v1/customers';
const TEMPLATE = '/api/v1/customers/{id}';

describe('GET /api/v1/customers', () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const customer = (
    tenant: Tenant,
    firstName: string,
    lastName: string,
    fields: Partial<{
      email: string;
      phone: string;
      document: string;
      documentType: string;
      address: string;
      city: string;
      department: string;
      isActive: boolean;
      isDeleted: boolean;
    }> = {},
  ) =>
    fixtures.db.customer.create({
      data: { organizationId: tenant.organization.id, firstName, lastName, ...fields },
      select: { id: true },
    });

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

  const names = (res: request.Response) =>
    (res.body.data as { firstName: string; lastName: string }[]).map((item) => `${item.firstName} ${item.lastName}`);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-clientes');
    beta = await fixtures.createTenant('beta-clientes');
    await customer(alpha, 'Ana', 'Ruiz', {
      email: 'ana@correo.test',
      phone: '3001234567',
      document: '1020304050',
      documentType: 'CC',
      address: 'Calle 1 # 2-3',
      city: 'Cali',
      department: 'Valle',
    });
    await customer(alpha, 'Carlos', 'Gómez', { phone: '3109876543', document: '900123456-7', documentType: 'NIT' });
    await customer(alpha, 'Beatriz', 'Pérez', { isActive: false });
    await customer(alpha, 'Borrado', 'Cliente', { isDeleted: true });
    await customer(beta, 'Ana', 'De Beta', { document: '1020304050', phone: '3001234567' });
  });
  afterAll(() => fixtures.cleanUp());

  it('el propietario recibe los clientes activos de su organización, por nombre', async () => {
    const res = await list(alpha.owner.email);

    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Ana Ruiz', 'Carlos Gómez']);
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      firstName: 'Ana',
      lastName: 'Ruiz',
      email: 'ana@correo.test',
      phone: '3001234567',
      document: '1020304050',
      documentType: 'CC',
      isActive: true,
      address: 'Calle 1 # 2-3',
      city: 'Cali',
      department: 'Valle',
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(res.body.pageInfo).toEqual({ nextCursor: null });
  });

  it('filtra por ciudad y por departamento', async () => {
    expect(names(await list(alpha.owner.email, { city: 'Cali' }))).toEqual(['Ana Ruiz']);
    expect(names(await list(alpha.owner.email, { department: 'Valle' }))).toEqual(['Ana Ruiz']);
    expect(names(await list(alpha.owner.email, { city: 'Cali', department: 'Antioquia' }))).toEqual([]);
    expect(names(await list(alpha.admin.email, { city: 'Bogotá' }))).toEqual([]);
  });

  it('ninguna organización ve clientes de otra', async () => {
    expect(names(await list(beta.owner.email))).toEqual(['Ana De Beta']);
    expect(names(await list(beta.admin.email))).toEqual(['Ana De Beta']);
  });

  it('el filtro de estado trae también los inactivos al propietario, nunca los borrados', async () => {
    expect(names(await list(alpha.owner.email, { status: 'inactive' }))).toEqual(['Beatriz Pérez']);
    expect(names(await list(alpha.owner.email, { status: 'all' }))).toEqual([
      'Ana Ruiz',
      'Beatriz Pérez',
      'Carlos Gómez',
    ]);
  });

  it('el administrador solo recibe activos, aunque pida los inactivos', async () => {
    expect(names(await list(alpha.admin.email, { status: 'all' }))).toEqual(['Ana Ruiz', 'Carlos Gómez']);
  });

  it('busca por nombre, apellido, nombre completo, documento y teléfono, sin distinguir mayúsculas', async () => {
    expect(names(await list(alpha.admin.email, { search: 'ANA' }))).toEqual(['Ana Ruiz']);
    expect(names(await list(alpha.admin.email, { search: 'gómez' }))).toEqual(['Carlos Gómez']);
    expect(names(await list(alpha.admin.email, { search: 'ana ruiz' }))).toEqual(['Ana Ruiz']);
    expect(names(await list(alpha.admin.email, { search: '900123' }))).toEqual(['Carlos Gómez']);
    expect(names(await list(alpha.admin.email, { search: '3001234' }))).toEqual(['Ana Ruiz']);
    expect(names(await list(alpha.admin.email, { search: 'no existe' }))).toEqual([]);
  });

  it('la búsqueda no cruza organizaciones', async () => {
    expect(names(await list(beta.owner.email, { search: '1020304050' }))).toEqual(['Ana De Beta']);
  });

  it('la paginación por cursor recorre toda la lista sin repetir ni saltar', async () => {
    const gamma = await fixtures.createTenant('gamma-clientes');
    const created = await Promise.all(
      Array.from({ length: 7 }, (_, index) => customer(gamma, index < 4 ? 'Igual' : `Cliente ${index}`, 'Mismo')),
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

    const page = await unwrap(api.GET(PATH, { params: { query: { search: 'carlos', limit: 10 } } })).finally(
      server.close,
    );

    expect(page.data.map((item) => item.firstName)).toEqual(['Carlos']);
  });
});

describe('GET /api/v1/customers/{id}', () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let ana: string;
  let minimo: string;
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
      .get(`${PATH}/${id}`)
      .set('cookie', await as(email));
    assertMatchesContract(contract, res, 'get', TEMPLATE);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-cliente-detalle');
    beta = await fixtures.createTenant('beta-cliente-detalle');
    const org = alpha.organization.id;
    const make = async (organizationId: string, firstName: string, fields: Record<string, unknown> = {}) =>
      (await fixtures.db.customer.create({ data: { organizationId, firstName, lastName: 'Prueba', ...fields } })).id;
    ana = await make(org, 'Ana', {
      email: 'ana@correo.test',
      phone: '3001234567',
      document: '1020304050',
      documentType: 'CC',
      address: 'Calle 1 # 2-3',
      city: 'Cali',
      department: 'Valle',
    });
    minimo = await make(org, 'Mínimo');
    inactivo = await make(org, 'Inactivo', { isActive: false });
    borrado = await make(org, 'Borrado', { isDeleted: true });
    deBeta = await make(beta.organization.id, 'De Beta');
  });
  afterAll(() => fixtures.cleanUp());

  it('recibe la identificación y el contacto del cliente', async () => {
    for (const email of [alpha.owner.email, alpha.admin.email]) {
      const res = await detail(email, ana);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id: ana,
        firstName: 'Ana',
        lastName: 'Prueba',
        email: 'ana@correo.test',
        phone: '3001234567',
        document: '1020304050',
        documentType: 'CC',
        address: 'Calle 1 # 2-3',
        city: 'Cali',
        department: 'Valle',
        isActive: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
    }
  });

  it('un cliente sin datos de contacto los trae vacíos', async () => {
    const res = await detail(alpha.owner.email, minimo);

    expect(res.body).toMatchObject({
      email: null,
      phone: null,
      document: null,
      documentType: null,
      address: null,
      city: null,
      department: null,
    });
  });

  it('un cliente de otra organización responde 404, también al propietario', async () => {
    for (const email of [alpha.owner.email, alpha.admin.email]) {
      const res = await detail(email, deBeta);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:not-found', status: 404 });
    }
    expect((await detail(beta.owner.email, ana)).status).toBe(404);
  });

  it('un cliente borrado responde 404', async () => {
    expect((await detail(alpha.owner.email, borrado)).status).toBe(404);
  });

  it('un cliente inactivo lo ve el propietario, no el administrador', async () => {
    const owner = await detail(alpha.owner.email, inactivo);
    expect(owner.status).toBe(200);
    expect(owner.body).toMatchObject({ firstName: 'Inactivo', isActive: false });
    expect((await detail(alpha.admin.email, inactivo)).status).toBe(404);
  });

  it('un identificador que no es un UUID responde 422', async () => {
    const res = await detail(alpha.owner.email, 'no-es-un-uuid');

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ errors: [{ field: 'id' }] });
  });

  it('sin sesión responde 401', async () => {
    const res = await request(app).get(`${PATH}/${ana}`);

    expect(res.status).toBe(401);
    assertMatchesContract(contract, res, 'get', TEMPLATE);
  });

  it('el contrato documenta el parámetro de ruta y el 404', () => {
    const operation = contract.paths[TEMPLATE]?.get;

    expect(operation?.operationId).toBe('getCustomer');
    expect(operation?.parameters).toEqual([expect.objectContaining({ name: 'id', in: 'path', required: true })]);
    expect(Object.keys(operation?.responses ?? {})).toEqual(expect.arrayContaining(['200', '401', '404', '422']));
  });

  it('@pos/api-client lee el detalle', async () => {
    const cookie = await as(alpha.owner.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    const found = await unwrap(api.GET('/api/v1/customers/{id}', { params: { path: { id: ana } } })).finally(
      server.close,
    );

    expect(found).toMatchObject({ firstName: 'Ana', city: 'Cali' });
  });
});
