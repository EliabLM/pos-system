import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const STATISTICS = '/api/v1/suppliers/{id}/statistics';
const PURCHASES = '/api/v1/suppliers/{id}/purchases';

describe('proveedores: estadísticas e historial de compras', { timeout: 20_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const newSupplier = async (name: string, extra: object = {}) =>
    (await db.supplier.create({ data: { organizationId: alpha.organization.id, name, ...extra } })).id;

  const buy = async (
    supplierId: string,
    total: number,
    purchaseDate: string,
    status: 'PENDING' | 'RECEIVED' | 'CANCELLED' = 'RECEIVED',
    extra: object = {},
  ) =>
    db.purchase.create({
      data: {
        organizationId: alpha.organization.id,
        supplierId,
        purchaseNumber: `C-${randomUUID().slice(0, 8)}`,
        total,
        status,
        purchaseDate: new Date(purchaseDate),
        ...extra,
      },
    });

  const get = async (cookie: string, template: string, id: string, query: object = {}) => {
    const res = await request(app).get(template.replace('{id}', id)).set('cookie', cookie).query(query);
    assertMatchesContract(contract, res, 'get', template);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-proveedor');
    beta = await fixtures.createTenant('beta-proveedor');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  }, 60_000);
  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  it('suma las compras sin contar las canceladas ni las eliminadas', async () => {
    const supplierId = await newSupplier('Andina');
    await buy(supplierId, 100_000, '2026-03-01T15:00:00.000Z');
    await buy(supplierId, 50_000, '2026-04-01T15:00:00.000Z', 'PENDING');
    await buy(supplierId, 900_000, '2026-05-01T15:00:00.000Z', 'CANCELLED');
    await buy(supplierId, 700_000, '2026-06-01T15:00:00.000Z', 'RECEIVED', { isDeleted: true, deletedAt: new Date() });

    const res = await get(owner, STATISTICS, supplierId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      totalPurchases: 2,
      totalSpent: 150_000,
      averagePurchase: 75_000,
      lastPurchaseDate: '2026-04-01T15:00:00.000Z',
    });
  });

  it('sin compras todo está en cero y no hay última compra', async () => {
    const res = await get(owner, STATISTICS, await newSupplier('Nuevo'));

    expect(res.body).toEqual({ totalPurchases: 0, totalSpent: 0, averagePurchase: 0, lastPurchaseDate: null });
  });

  it('el historial va de la compra más reciente a la más antigua, con las canceladas, por páginas', async () => {
    const supplierId = await newSupplier('Sur');
    const old = await buy(supplierId, 10_000, '2026-01-01T15:00:00.000Z');
    const twin = await buy(supplierId, 20_000, '2026-02-01T15:00:00.000Z');
    const cancelled = await buy(supplierId, 30_000, '2026-02-01T15:00:00.000Z', 'CANCELLED');
    const [higher, lower] = [twin, cancelled].sort((a, b) => (a.id < b.id ? 1 : -1));

    const first = await get(owner, PURCHASES, supplierId, { limit: 1 });
    const second = await get(owner, PURCHASES, supplierId, { limit: 2, cursor: first.body.pageInfo.nextCursor });

    expect(first.body.data).toEqual([
      {
        id: higher!.id,
        purchaseNumber: higher!.purchaseNumber,
        status: higher!.status,
        purchaseDate: '2026-02-01T15:00:00.000Z',
        total: Number(higher!.total),
      },
    ]);
    expect(second.body.data.map((purchase: { id: string }) => purchase.id)).toEqual([lower!.id, old.id]);
    expect(second.body.pageInfo.nextCursor).toBeNull();
  });

  it('el administrador recibe 403, como en la web', async () => {
    const supplierId = await newSupplier('Norte');

    for (const path of [STATISTICS, PURCHASES]) {
      expect((await get(admin, path, supplierId)).status).toBe(403);
    }
  });

  it('ni los de otra organización ni los eliminados existen (404)', async () => {
    const supplierId = await newSupplier('Oriente');
    const removed = await newSupplier('Occidente', { isDeleted: true, deletedAt: new Date() });

    for (const path of [STATISTICS, PURCHASES]) {
      for (const [cookie, id] of [[betaOwner, supplierId], [owner, removed]] as const) {
        const res = await get(cookie, path, id);
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Proveedor no encontrado');
      }
    }
  });

  it('sin sesión responde 401 y con un id o un cursor inválidos, 422', async () => {
    for (const path of [STATISTICS, PURCHASES]) {
      const res = await request(app).get(path.replace('{id}', randomUUID()));
      assertMatchesContract(contract, res, 'get', path);
      expect(res.status).toBe(401);
      expect((await get(owner, path, 'x')).status).toBe(422);
    }
    expect((await get(owner, PURCHASES, await newSupplier('Centro'), { cursor: 'nada' })).status).toBe(422);
  });
});
