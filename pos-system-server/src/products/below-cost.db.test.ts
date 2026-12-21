import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const WEB_URL = 'https://pos.example.test';
const PATH = '/api/v1/products';

describe('Precio bajo el costo', () => {
  const app = createApp({ webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let ownerCookie: string;
  let adminCookie: string;
  const ids = new Map<string, string>();

  async function product(
    tenant: Tenant,
    name: string,
    costPrice: number,
    salePrice: number,
    fields: Partial<{ isActive: boolean; isDeleted: boolean; sku: string }> = {},
  ) {
    const created = await fixtures.db.product.create({
      data: { organizationId: tenant.organization.id, name, costPrice, salePrice, ...fields },
      select: { id: true },
    });
    ids.set(name, created.id);
  }

  const list = async (cookie: string, query: Record<string, string | number>) => {
    const res = await request(app).get(PATH).query(query).set('cookie', cookie);
    assertMatchesContract(contract, res, 'get', PATH);
    return res;
  };

  const detail = async (cookie: string, name: string) => {
    const res = await request(app)
      .get(`${PATH}/${ids.get(name)}`)
      .set('cookie', cookie);
    assertMatchesContract(contract, res, 'get', `${PATH}/{id}`);
    return res;
  };

  const names = (res: request.Response) => (res.body.data as { name: string }[]).map((item) => item.name);

  const pages = async (cookie: string, query: Record<string, string | number>) => {
    const seen: string[][] = [];
    let cursor: string | null = null;
    do {
      const res: request.Response = await list(cookie, { ...query, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      seen.push(names(res));
      cursor = res.body.pageInfo.nextCursor as string | null;
    } while (cursor);
    return seen;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    await product(alpha, 'Atún', 6200, 5700, { sku: 'ATU-170' });
    await product(alpha, 'Huevos', 16450, 16000);
    await product(alpha, 'Azúcar', 4950, 4600);
    await product(alpha, 'Arroz', 2650.5, 2300.25);
    await product(alpha, 'Chocolate', 7100, 6990);
    await product(alpha, 'Panela', 4400, 4400);
    await product(alpha, 'Regalo', 0, 0);
    await product(alpha, 'Bolsa', 0, 100);
    await product(alpha, 'Galletas', 3000, 6800);
    await product(alpha, 'Leche vieja', 5000, 1000, { isActive: false });
    await product(alpha, 'Borrado', 5000, 1000, { isDeleted: true });
    await product(beta, 'Atún de beta', 9000, 100);
    ownerCookie = await signIn(app, alpha.owner.email);
    adminCookie = await signIn(app, alpha.admin.email);
  });
  afterAll(() => fixtures.cleanUp());

  it('el filtro trae los activos con precio menor que el costo, los que más pierden primero', async () => {
    const res = await list(ownerCookie, { belowCost: 'true' });

    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Atún', 'Huevos', 'Arroz', 'Azúcar', 'Chocolate']);
    expect((res.body.data as { lossPerUnit: number }[]).map((item) => item.lossPerUnit)).toEqual([
      500, 450, 350.25, 350, 110,
    ]);
  });

  it('pagina por cursor sin repetir ni saltar', async () => {
    expect(await pages(ownerCookie, { belowCost: 'true', limit: 2 })).toEqual([
      ['Atún', 'Huevos'],
      ['Arroz', 'Azúcar'],
      ['Chocolate'],
    ]);
  });

  it('se combina con la búsqueda y con el estado', async () => {
    expect(names(await list(ownerCookie, { belowCost: 'true', search: 'atu-' }))).toEqual(['Atún']);
    expect(names(await list(ownerCookie, { belowCost: 'true', status: 'all' }))).toHaveLength(5);
    expect(names(await list(ownerCookie, { belowCost: 'true', status: 'inactive' }))).toEqual([]);
  });

  it('el propietario recibe la pérdida por unidad en la lista y en el detalle, vacía si no pierde', async () => {
    const all = (await list(ownerCookie, {})).body.data as { name: string; lossPerUnit: number | null }[];
    const loss = Object.fromEntries(all.map((item) => [item.name, item.lossPerUnit]));

    expect(loss).toMatchObject({ Atún: 500, Panela: null, Regalo: null, Bolsa: null, Galletas: null });
    expect((await detail(ownerCookie, 'Atún')).body.lossPerUnit).toBe(500);
    expect((await detail(ownerCookie, 'Panela')).body.lossPerUnit).toBeNull();
    expect((await detail(ownerCookie, 'Leche vieja')).body.lossPerUnit).toBeNull();
  });

  it('al administrador el filtro le responde 403 y el campo no le llega', async () => {
    const filtered = await list(adminCookie, { belowCost: 'true' });

    expect(filtered.status).toBe(403);
    expect(filtered.body).not.toHaveProperty('data');
    for (const item of (await list(adminCookie, {})).body.data) expect(item).not.toHaveProperty('lossPerUnit');
    expect((await detail(adminCookie, 'Atún')).body).not.toHaveProperty('lossPerUnit');
  });

  it('subir el precio o bajar el costo quita el producto del filtro y de la marca', async () => {
    await fixtures.db.product.update({ where: { id: ids.get('Atún')! }, data: { salePrice: 6200 } });
    await fixtures.db.product.update({ where: { id: ids.get('Huevos')! }, data: { costPrice: 15000 } });

    expect(names(await list(ownerCookie, { belowCost: 'true' }))).toEqual(['Arroz', 'Azúcar', 'Chocolate']);
    expect((await detail(ownerCookie, 'Atún')).body.lossPerUnit).toBeNull();
  });

  it('un valor que no es true ni false responde 422', async () => {
    const res = await list(ownerCookie, { belowCost: 'si' });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ errors: [{ field: 'belowCost' }] });
  });

  it('el contrato documenta el filtro', () => {
    expect(contract.paths[PATH]?.get?.parameters ?? []).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'belowCost', in: 'query', required: false })]),
    );
  });
});
