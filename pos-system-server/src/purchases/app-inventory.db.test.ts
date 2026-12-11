import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

/**
 * The E2E of spec #341: what the owner does in the app (#354), with the same
 * client and the same calls, over real HTTP against the real API and database.
 * The screens are tested in pos-system-app.
 */
describe('E2E: el propietario recibe una compra y ajusta un producto desde la app', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let server: Awaited<ReturnType<typeof listen>>;
  let tenant: Tenant;
  let supplierId: string;
  let productId: string;

  beforeAll(async () => {
    tenant = await fixtures.createTenant('app-inventario');
    const organizationId = tenant.organization.id;
    supplierId = (await db.supplier.create({ data: { organizationId, name: 'Distribuidora de la app' } })).id;
    productId = (
      await db.product.create({
        data: { organizationId, name: 'Arroz de la app', costPrice: 1800, salePrice: 2400, currentStock: 3 },
      })
    ).id;
    server = await listen(app);
  });
  afterAll(async () => {
    await server.close();
    const where = { organizationId: tenant.organization.id };
    await db.auditLog.deleteMany({ where });
    await db.stockMovement.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.supplier.deleteMany({ where });
    await fixtures.cleanUp();
  });

  it('el stock sube al recibir y queda en lo contado al ajustar, sin duplicar los reintentos', async () => {
    const cookie = await signIn(app, tenant.owner.email);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });
    const stock = async () =>
      (await unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id: productId } } }))).currentStock;
    const pending = async () =>
      (await unwrap(api.GET('/api/v1/purchases', { params: { query: { status: 'PENDING', limit: 20 } } }))).data;
    // The purchase is created in the web.
    const { id } = await unwrap(
      api.POST('/api/v1/purchases', {
        params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
        body: { supplierId, items: [{ productId, quantity: 10, unitCost: 1700 }] },
      }),
    );

    // «Compras pendientes» → the detail.
    expect(await pending()).toMatchObject([{ id, total: 17000, supplier: { name: 'Distribuidora de la app' } }]);
    expect(await unwrap(api.GET('/api/v1/purchases/{id}', { params: { path: { id } } }))).toMatchObject({
      items: [{ productName: 'Arroz de la app', quantity: 10, unitCost: 1700 }],
    });

    // «Recibir», and the retry of a lost answer with the same key.
    const receiveKey = newIdempotencyKey();
    const receive = () =>
      unwrap(api.POST('/api/v1/purchases/{id}/receive', { params: { path: { id }, header: { 'Idempotency-Key': receiveKey } } }));
    expect(await receive()).toMatchObject({ status: 'RECEIVED' });
    expect(await receive()).toMatchObject({ status: 'RECEIVED' });
    expect(await stock()).toBe(13);
    expect(await pending()).toEqual([]);

    // «Ajuste» with the counted quantity, also retried.
    const adjustmentKey = newIdempotencyKey();
    const adjust = () =>
      unwrap(
        api.POST('/api/v1/stock-movements/adjustments', {
          params: { header: { 'Idempotency-Key': adjustmentKey } },
          body: { items: [{ productId, quantity: 11 }], reason: 'Conteo' },
        }),
      );
    expect(await adjust()).toMatchObject({ movements: [{ previousStock: 13, newStock: 11 }] });
    await adjust();
    expect(await stock()).toBe(11);
    expect(await db.stockMovement.count({ where: { productId } })).toBe(2);
  });
});
