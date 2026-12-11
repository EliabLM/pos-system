import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

/**
 * The E2E of spec #343: what a person does on the home screen of the app (#363),
 * with the same client and the same calls, over real HTTP against the real API
 * and database. The screens are tested in pos-system-app.
 */
describe('E2E: abrir la portada, tocar una alerta y llegar al producto', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let server: Awaited<ReturnType<typeof listen>>;
  let tenant: Tenant;
  let productId: string;

  beforeAll(async () => {
    tenant = await fixtures.createTenant('app-portada');
    const organizationId = tenant.organization.id;
    const product = { organizationId, costPrice: 1800, salePrice: 2400, minStock: 10 };
    productId = (await db.product.create({ data: { ...product, name: 'Arroz de la portada', currentStock: 0 } })).id;
    await db.product.create({ data: { ...product, name: 'Sal con stock de sobra', currentStock: 50 } });
    server = await listen(app);
  });
  afterAll(async () => {
    await server.close();
    const where = { organizationId: tenant.organization.id };
    await db.auditLog.deleteMany({ where });
    await db.stockMovement.deleteMany({ where });
    await fixtures.cleanUp();
  });

  const signedIn = async (email: string) => {
    const cookie = await signIn(app, email);
    return createApiClient({ baseUrl: server.url, getCookie: () => cookie });
  };

  it('el propietario ve la alerta, abre el producto, registra una Entrada y la alerta desaparece', async () => {
    const api = await signedIn(tenant.owner.email);
    const alerts = async () => (await unwrap(api.GET('/api/v1/dashboard/stock-alerts', { params: { query: {} } }))).data;

    // The home screen: the indicators, the stores of the picker and the alerts.
    expect(await unwrap(api.GET('/api/v1/dashboard/kpis', { params: { query: {} } }))).toMatchObject({
      today: { revenue: 0, salesCount: 0 },
    });
    expect((await unwrap(api.GET('/api/v1/stores', { params: { query: { limit: 100 } } }))).data).toMatchObject([
      { id: tenant.store.id },
    ]);
    const [alert, ...rest] = await alerts();
    expect(alert).toMatchObject({ productName: 'Arroz de la portada', currentStock: 0, minStock: 10, severity: 'critical' });
    expect(rest).toEqual([]);

    // The tap on the alert.
    const id = alert!.productId;
    expect(id).toBe(productId);
    expect(await unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id } } }))).toMatchObject({
      name: 'Arroz de la portada',
      currentStock: 0,
    });

    // «Entrada», and back on the home screen.
    await unwrap(
      api.POST('/api/v1/stock-movements/entries', {
        params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
        body: { items: [{ productId: id, quantity: 25 }] },
      }),
    );
    expect(await alerts()).toEqual([]);
  });

  it('el administrador ve su tienda en /me, la alerta y el producto sin el costo', async () => {
    await db.product.update({ where: { id: productId }, data: { currentStock: 1 } });
    const api = await signedIn(tenant.admin.email);

    expect(await unwrap(api.GET('/api/v1/me'))).toMatchObject({ role: 'ADMIN', store: { name: tenant.store.name } });
    const { data } = await unwrap(api.GET('/api/v1/dashboard/stock-alerts', { params: { query: {} } }));
    expect(data).toMatchObject([{ productId, severity: 'critical' }]);
    const detail = await unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id: productId } } }));
    expect(detail).not.toHaveProperty('costPrice');
  });
});
