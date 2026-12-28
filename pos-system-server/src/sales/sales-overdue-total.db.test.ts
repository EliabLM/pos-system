import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { overdueReceivable } from '@pos/core/sale-queries';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  shiftId: string;
}

describe('ventas: total vencido por cobrar', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let main: Counter;
  let north: Counter;
  let foreign: Counter;
  let ana: string;
  let luis: string;
  const sales = {} as Record<'anaOld' | 'luisCredit' | 'north' | 'later' | 'cancelled' | 'deleted' | 'dueToday', string>;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const cashier = await fixtures.createUser(label);
    await db.membership.create({ data: { userId: cashier.id, organizationId, role: 'ADMIN', defaultStoreId: storeId } });
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(cashier))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 2_500, currentStock: 1_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return {
      cashier,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      shiftId: opened.body.id as string,
    };
  };

  const sellOn = async (
    counter: Counter,
    day: string,
    dueDate: string,
    { quantity = 2, paid = 0, customerId, notes }: { quantity?: number; paid?: number; customerId?: string; notes?: string } = {},
  ) => {
    const organizationId = counter.organizationId;
    const placeholder = customerId
      ? null
      : await db.customer.create({ data: { organizationId, firstName: 'Antes', lastName: randomUUID() } });
    const res = await request(app)
      .post(SALES)
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId: customerId ?? placeholder?.id,
        status: 'CREDIT',
        dueDate,
        notes,
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    if (placeholder) await db.sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    return res.body.id as string;
  };

  const list = async (member: Member, query: Record<string, string | number> = {}) => {
    const res = await request(app).get(SALES).query(query).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', SALES);
    expect(res.status).toBe(200);
    return res;
  };
  const totalOf = async (member: Member, query: Record<string, string | number> = {}) =>
    (await list(member, { status: 'OVERDUE', ...query })).body.overdue?.total as number | null;
  const countsOf = async (member: Member, query: Record<string, string | number> = {}) => {
    const { salesCount, customersCount, withoutCustomerCount } = (await list(member, { status: 'OVERDUE', ...query })).body.overdue;
    return { salesCount, customersCount, withoutCustomerCount };
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-vencido');
    beta = await fixtures.createTenant('beta-vencido');
    const northStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    main = await counterIn(alpha, alpha.store.id, 'alfa-vencido-centro');
    north = await counterIn(alpha, northStore.id, 'alfa-vencido-norte');
    foreign = await counterIn(beta, beta.store.id, 'beta-vencido-caja');
    ana = (await db.customer.create({ data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Pérez' } })).id;
    luis = (await db.customer.create({ data: { organizationId: alpha.organization.id, firstName: 'Luis', lastName: 'Gómez' } })).id;

    sales.anaOld = await sellOn(main, '2026-03-01', '2026-03-31', { quantity: 4, paid: 3_000, customerId: ana, notes: 'Pedido de marzo' });
    sales.luisCredit = await sellOn(main, '2026-04-02', '2026-04-20', { quantity: 2, customerId: luis });
    await db.salePayment.create({
      data: { saleId: sales.luisCredit, paymentMethodId: (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Fiado', type: 'CREDIT' } })).id, shiftId: main.shiftId, amount: 5_000 },
    });
    sales.north = await sellOn(north, '2026-05-01', '2026-05-10', { quantity: 1, customerId: luis });
    sales.later = await sellOn(main, '2026-03-02', '2999-01-15', { quantity: 2, customerId: ana });
    sales.cancelled = await sellOn(main, '2026-03-03', '2026-03-10', { quantity: 8, customerId: ana });
    await db.sale.update({ where: { id: sales.cancelled }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    sales.deleted = await sellOn(main, '2026-03-04', '2026-03-11', { quantity: 8, customerId: ana });
    await db.sale.update({ where: { id: sales.deleted }, data: { isDeleted: true, deletedAt: new Date() } });
    sales.dueToday = await sellOn(main, '2026-03-05', new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10), { customerId: ana });
    await sellOn(foreign, '2026-03-01', '2026-03-31', { quantity: 20 });
  }, 90_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('suma el saldo de todas las vencidas de todas las tiendas, sin contar el pago con Crédito, anuladas ni borradas', async () => {
    expect(await totalOf(alpha.owner)).toBe(7_000 + 5_000 + 2_500);
  });

  it('suma todas las páginas, no solo la cargada', async () => {
    const page = await list(alpha.owner, { status: 'OVERDUE', limit: 1 });
    expect(page.body.data).toHaveLength(1);
    expect(page.body.pageInfo.nextCursor).not.toBeNull();
    expect(page.body.overdue.total).toBe(14_500);
  });

  it('cuenta las ventas, los clientes distintos y las ventas sin cliente', async () => {
    const orphan = await sellOn(north, '2026-05-02', '2026-05-12', { quantity: 2 });
    expect(await countsOf(alpha.owner)).toEqual({ salesCount: 4, customersCount: 2, withoutCustomerCount: 1 });
    expect(await totalOf(alpha.owner)).toBe(19_500);
    expect(await countsOf(north.cashier)).toEqual({ salesCount: 2, customersCount: 1, withoutCustomerCount: 1 });
    await db.sale.update({ where: { id: orphan }, data: { isDeleted: true, deletedAt: new Date() } });
  });

  it('una venta que vence hoy no suma', async () => {
    const ids = (await list(alpha.owner, { status: 'OVERDUE' })).body.data.map((sale: { id: string }) => sale.id);
    expect(ids).not.toContain(sales.dueToday);
  });

  it.each([
    ['tienda', () => ({ storeId: north.storeId }), 2_500],
    ['cliente', () => ({ customerId: ana }), 7_000],
    ['fechas', () => ({ from: '2026-04-01', to: '2026-04-30' }), 5_000],
    ['valor mínimo', () => ({ minTotal: 5_000 }), 12_000],
    ['valor máximo', () => ({ maxTotal: 5_000 }), 7_500],
    ['búsqueda', () => ({ search: 'marzo' }), 7_000],
    ['sin coincidencias', () => ({ search: 'nada que coincida' }), 0],
  ] as const)('cambia con el filtro de %s', async (_name, query, expected) => {
    expect(await totalOf(alpha.owner, query())).toBe(expected);
  });

  it('el administrador ve el total solo de su tienda', async () => {
    expect(await totalOf(main.cashier)).toBe(12_000);
    expect(await totalOf(north.cashier)).toBe(2_500);
  });

  it('el total de un negocio no mezcla las ventas de otro', async () => {
    expect(await totalOf(beta.owner)).toBe(50_000);
  });

  it.each([['PAID'], ['CREDIT'], ['CANCELLED']])('con el estado %s el total no aparece', async (status) => {
    expect((await list(alpha.owner, { status })).body.overdue).toBeNull();
  });

  it('sin estado el total no aparece', async () => {
    expect((await list(alpha.owner)).body.overdue).toBeNull();
  });

  it('se evalúa en el momento que se pida: antes del vencimiento no hay saldo vencido y después sí', async () => {
    const scope = { organizationId: alpha.organization.id, isDeleted: false };
    const at = (iso: string) => overdueReceivable(db, scope, new Date(iso)).then((found) => found.total.toNumber());

    expect(await at('2026-03-31T12:00:00-05:00')).toBe(0);
    expect(await at('2026-04-01T12:00:00-05:00')).toBe(7_000);
    expect(await at('2026-04-21T12:00:00-05:00')).toBe(12_000);
    expect(await at('2026-05-11T12:00:00-05:00')).toBe(14_500);
  });
});
