import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

describe('operaciones a la vez sobre los mismos productos (#444)', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let tenant: Tenant;
  let owner: string;
  let centro: string;
  let norte: string;
  let cash: string;
  let seller: string;
  let supplier: string;

  const post = async (cookie: string, path: string, body: object = {}) =>
    request(app).post(`/api/v1${path}`).set('cookie', cookie).set('idempotency-key', randomUUID()).send(body);

  const created = async (response: ReturnType<typeof post>): Promise<string> => {
    const res = await response;
    if (res.status !== 201) throw new Error(`${res.status}: ${res.text}`);
    return res.body.id;
  };

  const cashierIn = async (storeId: string, label: string) => {
    const organizationId = tenant.organization.id;
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId, role: 'ADMIN', defaultStoreId: storeId },
    });
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const cookie = await signIn(app, cashier.email);
    await created(post(cookie, '/shifts', { cashRegisterId: caja.id, base: 100_000 }));
    return cookie;
  };

  const twoProducts = async (currentStock = 10) => {
    const rows = [];
    for (const name of ['Arroz', 'Aceite']) {
      rows.push(
        await db.product.create({
          data: { organizationId: tenant.organization.id, name, costPrice: 1_000, salePrice: 3_000, currentStock },
          select: { id: true },
        }),
      );
    }
    const [low, high] = rows.map((row) => row.id).sort();
    return { low: low as string, high: high as string };
  };

  const saleOf = (...productIds: string[]) => ({
    sellerId: seller,
    status: 'PAID',
    items: productIds.map((productId) => ({ productId, quantity: 1 })),
    payments: [{ paymentMethodId: cash, amount: productIds.length * 3_000 }],
  });
  const sell = (cookie: string, ...productIds: string[]) => post(cookie, '/sales', saleOf(...productIds));

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;

  const untilWaiting = async (expected: number) => {
    for (let attempt = 0; attempt < 400; attempt += 1) {
      const [row] = await db.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (row && row.waiting >= expected) return;
      await sleep(10);
    }
    throw new Error(`no hay ${expected} operaciones esperando un bloqueo`);
  };

  const crossOn = async (
    productId: string,
    mode: 'KEY SHARE' | 'UPDATE',
    operations: (() => ReturnType<typeof post>)[],
  ): Promise<number[]> => {
    const running: ReturnType<typeof post>[] = [];
    await db.$transaction(
      async (tx) => {
        await tx.$queryRawUnsafe(`SELECT 1 FROM products WHERE id = $1::uuid FOR ${mode}`, productId);
        for (const operation of operations) {
          running.push(operation());
          await untilWaiting(running.length);
        }
      },
      { timeout: 20_000 },
    );
    return (await Promise.all(running)).map((res) => res.status);
  };

  beforeAll(async () => {
    tenant = await fixtures.createTenant('cruces');
    const organizationId = tenant.organization.id;
    const other = await db.store.create({ data: { organizationId, name: 'Tienda Norte', address: 'Calle 2' } });
    owner = await signIn(app, tenant.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    seller = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
    supplier = (await db.supplier.create({ data: { organizationId, name: 'Distribuidora' } })).id;
    centro = await cashierIn(tenant.store.id, 'cruces-centro');
    norte = await cashierIn(other.id, 'cruces-norte');
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('dos ventas del mismo producto en tiendas distintas se registran las dos', async () => {
    const { low } = await twoProducts();

    const statuses = await crossOn(low, 'KEY SHARE', [() => sell(centro, low), () => sell(norte, low)]);

    expect(statuses).toEqual([201, 201]);
    expect(await stockOf(low)).toBe(8);
  });

  it('aprobar una venta pendiente no se cruza con una venta de otra tienda', async () => {
    const { low, high } = await twoProducts(1);
    const pending = await created(
      post(centro, '/pending-sales', {
        ...saleOf(low),
        items: [{ productId: low, quantity: 2 }],
        payments: [{ paymentMethodId: cash, amount: 6_000 }],
      }),
    );
    await db.product.updateMany({ where: { id: { in: [low, high] } }, data: { currentStock: 10 } });

    const statuses = await crossOn(low, 'KEY SHARE', [
      () => post(owner, `/pending-sales/${pending}/approve`),
      () => sell(norte, low),
    ]);

    expect(statuses).toEqual([200, 201]);
    expect(await stockOf(low)).toBe(7);
  });

  it('anular una venta no se cruza con una venta de otra tienda', async () => {
    const { low } = await twoProducts();
    const sale = await created(sell(centro, low));

    const statuses = await crossOn(low, 'KEY SHARE', [
      () => post(centro, `/sales/${sale}/cancel`, { reason: 'Prueba' }),
      () => sell(norte, low),
    ]);

    expect(statuses).toEqual([200, 201]);
    expect(await stockOf(low)).toBe(9);
  });

  it('crear una compra no se cruza con una venta, aunque sus productos lleguen en otro orden', async () => {
    const { low, high } = await twoProducts();

    const statuses = await crossOn(low, 'UPDATE', [
      () => sell(centro, low, high),
      () =>
        post(owner, '/purchases', {
          supplierId: supplier,
          items: [high, low].map((productId) => ({ productId, quantity: 1, unitCost: 1_000 })),
        }),
    ]);

    expect(statuses).toEqual([201, 201]);
    expect(await stockOf(low)).toBe(9);
    expect(await stockOf(high)).toBe(9);
  });

  it('recibir una compra no se cruza con una venta', async () => {
    const { low, high } = await twoProducts();
    const purchase = await created(
      post(owner, '/purchases', {
        supplierId: supplier,
        items: [high, low].map((productId) => ({ productId, quantity: 5, unitCost: 1_000 })),
      }),
    );

    const statuses = await crossOn(low, 'KEY SHARE', [
      () => post(owner, `/purchases/${purchase}/receive`),
      () => sell(centro, high, low),
    ]);

    expect(statuses).toEqual([200, 201]);
    expect(await stockOf(low)).toBe(14);
    expect(await stockOf(high)).toBe(14);
  });

  it('enviar una venta para aprobación no se cruza con una venta de otra tienda', async () => {
    const { low, high } = await twoProducts(1);

    const statuses = await crossOn(low, 'UPDATE', [
      () => sell(norte, low, high),
      () =>
        post(centro, '/pending-sales', {
          ...saleOf(high, low),
          items: [high, low].map((productId) => ({ productId, quantity: 2 })),
          payments: [{ paymentMethodId: cash, amount: 12_000 }],
        }),
    ]);

    expect(statuses).toEqual([201, 201]);
    expect(await stockOf(low)).toBe(0);
    expect(await stockOf(high)).toBe(0);
  });
});
