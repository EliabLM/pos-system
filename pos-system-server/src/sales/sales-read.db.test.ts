import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';

/** A store where sales are made: its caja is open by `cashier`, and what it sells. */
interface Counter {
  cashier: Member;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
}

describe('ventas: lista y detalle', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  /** A new administrator of a store of `tenant`, with its own open shift. */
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
    return { cashier, storeId, sellerId: seller.id, productId: product.id, cashId: cash.id };
  };

  /** Sells 2 units (5,000) on `day`; paid in cash unless it says otherwise. */
  const sellOn = async (
    counter: Counter,
    day: string,
    { dueDate, paid, customerId }: { dueDate?: string; paid?: number; customerId?: string } = {},
  ) => {
    const amount = paid ?? (dueDate ? 0 : 5_000);
    const res = await request(app)
      .post(SALES)
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId,
        status: dueDate ? 'CREDIT' : 'PAID',
        dueDate,
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity: 2 }],
        payments: amount > 0 ? [{ paymentMethodId: counter.cashId, amount }] : [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body as { id: string; saleNumber: string };
  };

  const list = async (member: Member, query: Record<string, string | number> = {}) => {
    const res = await request(app).get(SALES).query(query).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', SALES);
    return res;
  };
  const detail = async (member: Member, id: string) => {
    const res = await request(app).get(`${SALES}/${id}`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', `${SALES}/{id}`);
    return res;
  };
  const idsOf = (res: request.Response) => (res.body.data as { id: string }[]).map((sale) => sale.id);

  /** Alpha sells in two stores; beta in one. Ids of the sales, by name. */
  let main: Counter;
  let north: Counter;
  let foreign: Counter;
  let customerId: string;
  const sales = {} as Record<'paid' | 'credit' | 'overdue' | 'cancelled' | 'north' | 'foreign', string>;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-lista');
    beta = await fixtures.createTenant('beta-lista');
    const northStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    main = await counterIn(alpha, alpha.store.id, 'alfa-lista-centro');
    north = await counterIn(alpha, northStore.id, 'alfa-lista-norte');
    foreign = await counterIn(beta, beta.store.id, 'beta-lista-caja');
    customerId = (
      await db.customer.create({ data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Pérez' } })
    ).id;

    sales.paid = (await sellOn(main, '2026-03-01')).id;
    sales.credit = (await sellOn(main, '2026-03-02', { dueDate: '2999-01-15', paid: 1_000, customerId })).id;
    sales.overdue = (await sellOn(main, '2026-03-03', { dueDate: '2026-04-01' })).id;
    sales.cancelled = (await sellOn(main, '2026-03-04')).id;
    // Anular arrives with #324: until then, the status the web writes.
    await db.sale.update({ where: { id: sales.cancelled }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    sales.north = (await sellOn(north, '2026-03-05')).id;
    sales.foreign = (await sellOn(foreign, '2026-03-06')).id;
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('lista', () => {
    it('el propietario ve las ventas de todas sus tiendas, de la más reciente a la más antigua', async () => {
      const res = await list(alpha.owner);

      expect(res.status).toBe(200);
      expect(idsOf(res)).toEqual([sales.north, sales.cancelled, sales.overdue, sales.credit, sales.paid]);
      expect(res.body.pageInfo).toEqual({ nextCursor: null });
      expect(res.body.data[3]).toEqual({
        id: sales.credit,
        saleNumber: expect.stringMatching(/-\d{6}$/),
        status: 'CREDIT',
        overdue: false,
        saleDate: '2026-03-02T15:00:00.000Z',
        dueDate: '2999-01-15',
        total: 5_000,
        balance: 4_000,
        approvedWithoutStock: false,
        store: { id: alpha.store.id, name: alpha.store.name },
        seller: { id: main.sellerId, name: 'Vendedora alfa-lista-centro' },
        customer: { id: customerId, name: 'Ana Pérez' },
      });
    });

    it('el administrador solo ve las de su tienda', async () => {
      expect(idsOf(await list(main.cashier))).toEqual([sales.cancelled, sales.overdue, sales.credit, sales.paid]);
      expect(idsOf(await list(north.cashier))).toEqual([sales.north]);
    });

    it.each([
      ['PAID', ['north', 'paid']],
      // A venta a crédito stays one when it is past due.
      ['CREDIT', ['overdue', 'credit']],
      ['OVERDUE', ['overdue']],
      ['CANCELLED', ['cancelled']],
    ] as const)('filtra por estado %s', async (status, expected) => {
      const res = await list(alpha.owner, { status });
      expect(res.status).toBe(200);
      expect(idsOf(res)).toEqual(expected.map((name) => sales[name]));
    });

    it('marca la vencida por su fecha de vencimiento, y una anulada no debe nada', async () => {
      const res = await list(alpha.owner);
      const byId = new Map(
        (res.body.data as { id: string; status: string; overdue: boolean; balance: number }[]).map((sale) => [sale.id, sale]),
      );
      expect(byId.get(sales.overdue)).toMatchObject({ status: 'CREDIT', overdue: true, balance: 5_000 });
      expect(byId.get(sales.credit)).toMatchObject({ status: 'CREDIT', overdue: false });
      expect(byId.get(sales.cancelled)).toMatchObject({ status: 'CANCELLED', overdue: false, balance: 0 });
    });

    it('una venta que vence hoy no está vencida; la que se pagó completa tampoco', async () => {
      const counter = await counterIn(beta, beta.store.id, 'beta-lista-vence-hoy');
      const today = businessDayKey(new Date());
      const dueToday = (await sellOn(counter, '2026-02-01', { dueDate: today })).id;
      // Paid in full at creation: past its due date, but nothing to collect.
      const settled = (await sellOn(counter, '2026-02-02', { dueDate: '2026-02-03', paid: 5_000 })).id;

      const overdue = idsOf(await list(beta.owner, { status: 'OVERDUE' }));

      expect(overdue).not.toContain(dueToday);
      expect(overdue).not.toContain(settled);
      expect((await detail(beta.owner, settled)).body).toMatchObject({ overdue: false, balance: 0 });
    });

    it('una venta marcada OVERDUE en la base sale a crédito, vencida según su fecha', async () => {
      const counter = await counterIn(beta, beta.store.id, 'beta-lista-vieja');
      const old = (await sellOn(counter, '2026-01-10', { dueDate: '2026-01-20' })).id;
      await db.sale.update({ where: { id: old }, data: { status: 'OVERDUE' } });

      const res = await list(beta.owner, { status: 'OVERDUE' });

      expect(res.body.data).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: old, status: 'CREDIT', overdue: true })]),
      );
    });

    it('filtra por fecha: días de Colombia, ambos incluidos', async () => {
      const between = await list(alpha.owner, { from: '2026-03-02', to: '2026-03-03' });
      expect(idsOf(between)).toEqual([sales.overdue, sales.credit]);
      expect(idsOf(await list(alpha.owner, { from: '2026-03-04' }))).toEqual([sales.north, sales.cancelled]);
      expect(idsOf(await list(alpha.owner, { to: '2026-03-01' }))).toEqual([sales.paid]);
      expect(idsOf(await list(alpha.owner, { to: '2026-02-28' }))).toEqual([]);
    });

    it('combina fecha y estado', async () => {
      expect(idsOf(await list(alpha.owner, { from: '2026-03-02', status: 'PAID' }))).toEqual([sales.north]);
    });

    it('el propietario filtra por tienda', async () => {
      expect(idsOf(await list(alpha.owner, { storeId: north.storeId }))).toEqual([sales.north]);
    });

    it('el administrador que pide otra tienda recibe 403; la suya, sus ventas', async () => {
      const res = await list(main.cashier, { storeId: north.storeId });
      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo puedes ver las ventas de tu tienda asignada');
      expect((await list(north.cashier, { storeId: north.storeId })).status).toBe(200);
    });

    it('un administrador sin tienda asignada recibe 403', async () => {
      const homeless = await fixtures.createUser('alfa-lista-sin-tienda');
      await db.membership.create({ data: { userId: homeless.id, organizationId: alpha.organization.id, role: 'ADMIN' } });
      expect((await list(homeless)).status).toBe(403);
      expect((await detail(homeless, sales.paid)).status).toBe(403);
    });

    it('ninguna organización ve las ventas de otra, ni pidiendo su tienda', async () => {
      expect(idsOf(await list(beta.owner))).not.toEqual(expect.arrayContaining([sales.paid]));
      expect(idsOf(await list(beta.owner))).toContain(sales.foreign);
      expect(idsOf(await list(alpha.owner))).not.toContain(sales.foreign);
      expect(idsOf(await list(beta.owner, { storeId: alpha.store.id }))).toEqual([]);
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(SALES);
      assertMatchesContract(contract, res, 'get', SALES);
      expect(res.status).toBe(401);
    });

    it('pagina por cursor sin repetir ni saltar ventas', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await list(alpha.owner, { limit: 2, ...(cursor ? { cursor } : {}) });
        expect(res.status).toBe(200);
        seen.push(...idsOf(res));
        cursor = res.body.pageInfo.nextCursor;
      } while (cursor);
      expect(seen).toEqual([sales.north, sales.cancelled, sales.overdue, sales.credit, sales.paid]);
    });

    it('la página siguiente no salta ventas si la última vista dejó de cumplir el filtro', async () => {
      const counter = await counterIn(beta, beta.store.id, 'beta-lista-cursor');
      const [oldest, middle, newest] = [
        (await sellOn(counter, '2025-05-01', { dueDate: '2999-01-01' })).id,
        (await sellOn(counter, '2025-05-02', { dueDate: '2999-01-01' })).id,
        (await sellOn(counter, '2025-05-03', { dueDate: '2999-01-01' })).id,
      ];
      const query = { status: 'CREDIT', from: '2025-05-01', to: '2025-05-03', limit: 2 };
      const first = await list(beta.owner, query);
      expect(idsOf(first)).toEqual([newest, middle]);
      // An abono completes it between two pages.
      await db.sale.update({ where: { id: middle }, data: { status: 'PAID' } });

      const second = await list(beta.owner, { ...query, cursor: first.body.pageInfo.nextCursor });

      expect(idsOf(second)).toEqual([oldest]);
    });

    it('rechaza un cursor que no es de esta lista, también el de una venta ajena (422)', async () => {
      const foreignCursor = Buffer.from(JSON.stringify([sales.foreign])).toString('base64url');
      const otherStore = Buffer.from(JSON.stringify([sales.north])).toString('base64url');
      expect((await list(alpha.owner, { cursor: 'no-es-un-cursor' })).status).toBe(422);
      expect((await list(alpha.owner, { cursor: foreignCursor })).status).toBe(422);
      expect((await list(main.cashier, { cursor: otherStore })).status).toBe(422);
    });

    it.each([
      [{ status: 'PENDING' }, 'status'],
      [{ from: '01/03/2026' }, 'from'],
      [{ to: '2026-13-01' }, 'to'],
      [{ storeId: 'x' }, 'storeId'],
      [{ limit: '0' }, 'limit'],
    ])('valida los filtros (422): %o', async (query, field) => {
      const res = await list(alpha.owner, query);
      expect(res.status).toBe(422);
      expect(res.body.errors.map((error: { field: string }) => error.field)).toEqual([field]);
    });
  });

  describe('detalle', () => {
    it('trae productos, pagos, saldo por cobrar, vendedor y cliente', async () => {
      const res = await detail(main.cashier, sales.credit);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: sales.credit,
        status: 'CREDIT',
        overdue: false,
        dueDate: '2999-01-15',
        total: 5_000,
        paid: 1_000,
        balance: 4_000,
        store: { id: alpha.store.id, name: alpha.store.name },
        seller: { id: main.sellerId, name: 'Vendedora alfa-lista-centro' },
        customer: { id: customerId, name: 'Ana Pérez' },
        createdBy: { id: main.cashier.id, name: main.cashier.name },
        items: [{ productName: 'Arroz alfa-lista-centro', quantity: 2, unitPrice: 2_500, subtotal: 5_000 }],
        payments: [{ amount: 1_000, paymentMethod: { type: 'CASH' } }],
      });
    });

    it('el propietario ve la de cualquier tienda', async () => {
      expect((await detail(alpha.owner, sales.north)).status).toBe(200);
    });

    it.each([
      ['de otra tienda, para el administrador', () => main.cashier, () => sales.north],
      ['de otra organización, para el propietario', () => beta.owner, () => sales.paid],
      ['de otra organización, para el administrador', () => foreign.cashier, () => sales.paid],
      ['que no existe', () => alpha.owner, () => randomUUID()],
    ])('una venta %s es 404', async (_label, member, id) => {
      const res = await detail(member(), id());
      expect(res.status).toBe(404);
      expect(res.body.detail).toBe('Venta no encontrada');
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(`${SALES}/${sales.paid}`);
      assertMatchesContract(contract, res, 'get', `${SALES}/{id}`);
      expect(res.status).toBe(401);
    });

    it('un id que no es un uuid es 422', async () => {
      expect((await detail(alpha.owner, 'x')).status).toBe(422);
    });
  });
});
