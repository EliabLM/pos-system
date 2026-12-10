import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const BALANCE = '/api/v1/customers/{id}/balance';

/** A store of a tenant with an administrator selling in its open shift. */
interface Counter {
  cashier: Member;
  storeId: string;
  productId: string;
  sellerId: string;
  cashId: string;
}

describe('clientes: saldo por cobrar', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let main: Counter;
  let north: Counter;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const write = async (member: Member, path: string, body: object) => {
    const res = await request(app)
      .post(path)
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send(body);
    if (res.status !== 201) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const cashier = await fixtures.createUser(label);
    await db.membership.create({ data: { userId: cashier.id, organizationId, role: 'ADMIN', defaultStoreId: storeId } });
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    await write(cashier, '/api/v1/shifts', { cashRegisterId: caja.id, base: 0 });
    const product = await db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 2_500, currentStock: 1_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return { cashier, storeId, productId: product.id, sellerId: seller.id, cashId: cash.id };
  };

  const newCustomer = async (tenant: Tenant, firstName: string, isActive = true) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName: 'Pérez', isActive } }))
      .id;

  /** 4 units (10,000) to `customerId`: a crédito if it has a due date, paid in full otherwise. */
  const sell = async (
    counter: Counter,
    customerId: string,
    { dueDate, initial = 0 }: { dueDate?: string; initial?: number } = {},
  ) => {
    const amount = dueDate ? initial : 10_000;
    const sale = await write(counter.cashier, '/api/v1/sales', {
      sellerId: counter.sellerId,
      customerId,
      status: dueDate ? 'CREDIT' : 'PAID',
      dueDate,
      items: [{ productId: counter.productId, quantity: 4 }],
      payments: amount > 0 ? [{ paymentMethodId: counter.cashId, amount }] : [],
    });
    return sale as { id: string; saleNumber: string };
  };

  const abonar = (counter: Counter, saleId: string, amount: number) =>
    write(counter.cashier, `/api/v1/sales/${saleId}/payments`, { paymentMethodId: counter.cashId, amount });

  const balanceOf = async (member: Member, customerId: string) => {
    const res = await request(app).get(`/api/v1/customers/${customerId}/balance`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', BALANCE);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-saldo');
    beta = await fixtures.createTenant('beta-saldo');
    const northStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    main = await counterIn(alpha, alpha.store.id, 'alfa-saldo-centro');
    north = await counterIn(alpha, northStore.id, 'alfa-saldo-norte');
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('suma los saldos de sus ventas a crédito, marca las vencidas y trae sus abonos', async () => {
    const customerId = await newCustomer(alpha, 'Ana');
    const later = await sell(main, customerId, { dueDate: '2999-01-15', initial: 1_000 });
    const overdue = await sell(main, customerId, { dueDate: '2026-01-15' });
    const settled = await sell(main, customerId, { dueDate: '2999-01-15' });
    await abonar(main, settled.id, 10_000);
    await abonar(main, overdue.id, 2_000);
    // Neither a sale paid at once nor a cancelled one is owed.
    await sell(main, customerId);
    const cancelled = await sell(main, customerId, { dueDate: '2999-01-15', initial: 500 });
    await db.sale.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });

    const res = await balanceOf(main.cashier, customerId);

    expect(res.status).toBe(200);
    expect(res.body.balance).toBe(17_000);
    // The one that fell due first goes first.
    expect(res.body.sales).toEqual([
      expect.objectContaining({ id: overdue.id, overdue: true, dueDate: '2026-01-15', total: 10_000, balance: 8_000 }),
      expect.objectContaining({ id: later.id, overdue: false, status: 'CREDIT', balance: 9_000 }),
    ]);
    // The abonos, newest first, also the first payment and the ones of a sale already settled.
    expect(
      res.body.payments.map((payment: { amount: number; sale: { id: string } }) => [payment.sale.id, payment.amount]),
    ).toEqual([
      [overdue.id, 2_000],
      [settled.id, 10_000],
      [later.id, 1_000],
    ]);
    expect(res.body.payments[0]).toEqual({
      id: expect.any(String),
      amount: 2_000,
      reference: null,
      paymentDate: expect.any(String),
      paymentMethod: { id: main.cashId, name: 'Efectivo alfa-saldo-centro', type: 'CASH' },
      sale: { id: overdue.id, saleNumber: overdue.saleNumber },
    });
  });

  it('el propietario ve la cartera de todas las tiendas; el administrador, la de la suya', async () => {
    const customerId = await newCustomer(alpha, 'Berta');
    const here = await sell(main, customerId, { dueDate: '2999-01-15' });
    const there = await sell(north, customerId, { dueDate: '2999-02-15', initial: 3_000 });

    const owner = await balanceOf(alpha.owner, customerId);
    expect(owner.body.balance).toBe(17_000);
    expect(owner.body.sales.map((sale: { id: string }) => sale.id)).toEqual([here.id, there.id]);

    const admin = await balanceOf(north.cashier, customerId);
    expect(admin.body.balance).toBe(7_000);
    expect(admin.body.sales.map((sale: { id: string }) => sale.id)).toEqual([there.id]);
    expect(admin.body.payments).toHaveLength(1);
  });

  it('sin ventas a crédito no debe nada', async () => {
    const res = await balanceOf(alpha.owner, await newCustomer(alpha, 'Carla'));
    expect(res.body).toEqual({ balance: 0, sales: [], payments: [] });
  });

  it('un cliente inactivo solo lo ve el propietario', async () => {
    const customerId = await newCustomer(alpha, 'Dora', false);
    expect((await balanceOf(alpha.owner, customerId)).status).toBe(200);
    expect((await balanceOf(main.cashier, customerId)).status).toBe(404);
  });

  it('ninguna organización ve el saldo de los clientes de otra (404)', async () => {
    const customerId = await newCustomer(alpha, 'Elena');
    for (const member of [beta.owner, beta.admin]) {
      const res = await balanceOf(member, customerId);
      expect(res.status).toBe(404);
      expect(res.body.detail).toBe('No existe ese cliente');
    }
  });

  it('un administrador sin tienda asignada recibe 403', async () => {
    const homeless = await fixtures.createUser('alfa-saldo-sin-tienda');
    await db.membership.create({ data: { userId: homeless.id, organizationId: alpha.organization.id, role: 'ADMIN' } });
    expect((await balanceOf(homeless, await newCustomer(alpha, 'Fany'))).status).toBe(403);
  });

  it('sin sesión responde 401 y un id que no es un uuid, 422', async () => {
    const res = await request(app).get(`/api/v1/customers/${randomUUID()}/balance`);
    assertMatchesContract(contract, res, 'get', BALANCE);
    expect(res.status).toBe(401);
    expect((await balanceOf(alpha.owner, 'x')).status).toBe(422);
  });
});
