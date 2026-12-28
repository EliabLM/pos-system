import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { loadDueReceivables } from '@pos/core/accounts-receivable';
import { receivablesDue } from '@pos/core/receivables-due';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const RECEIVABLE = '/api/v1/accounts-receivable';
const NOW = new Date('2026-12-28T10:00:00-05:00');

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  creditId: string;
  shiftId: string;
}

describe('cuentas por cobrar: ver quién debe (#897)', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let example: Tenant;
  let alpha: Tenant;
  let beta: Tenant;
  let edges: Tenant;
  let edgesCounter: Counter;
  const edgeSales = {} as Record<'today' | 'week' | 'eighth' | 'yesterday', string>;
  let contract: OpenApiDocument;
  let centro: Counter;
  let norte: Counter;
  let alphaCentro: Counter;
  let alphaNorte: Counter;
  const ids = {} as Record<'marta' | 'rosa' | 'jorge' | 'clavo', string>;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string, cashier?: Member): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const member = cashier ?? (await fixtures.createUser(label));
    if (!cashier) {
      await db.membership.create({ data: { userId: member.id, organizationId, role: 'ADMIN', defaultStoreId: storeId } });
    }
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 10_000, currentStock: 10_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    const credit = await db.paymentMethod.create({ data: { organizationId, name: `Fiado ${label}`, type: 'CREDIT' } });
    return {
      cashier: member,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      creditId: credit.id,
      shiftId: opened.body.id as string,
    };
  };

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string, extra: { document?: string; phone?: string } = {}) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, documentType: 'CC', ...extra } })).id;

  const sellOn = async (
    counter: Counter,
    { units, dueDate, customerId, paid = 0, day = '2026-11-20' }: { units: number; dueDate: string; customerId: string | null; paid?: number; day?: string },
  ) => {
    const placeholder = customerId
      ? null
      : await db.customer.create({ data: { organizationId: counter.organizationId, firstName: 'Antes', lastName: randomUUID() } });
    const res = await request(app)
      .post('/api/v1/sales')
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId: customerId ?? placeholder?.id,
        status: 'CREDIT',
        dueDate,
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity: units }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    if (placeholder) await db.sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    return res.body.id as string;
  };

  const receivable = async (member: Member, query: Record<string, string> = {}) => {
    const res = await request(app).get(RECEIVABLE).query(query).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', RECEIVABLE);
    expect(res.status).toBe(200);
    return res.body as {
      store: { id: string; name: string } | null;
      summary: { total: number; overdue: number; customers: number; overdueCustomers: number; withoutCustomer: { balance: number; overdue: number } | null; upcoming: { from: string; to: string; amount: number; count: number } };
      customers: { customer: { id: string; firstName: string; isActive: boolean } | null; balance: number; overdue: number; salesCount: number; oldestDueDate: string | null }[];
    };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    example = await fixtures.createTenant('ejemplo-cxc');
    alpha = await fixtures.createTenant('alfa-cxc');
    beta = await fixtures.createTenant('beta-cxc');
    edges = await fixtures.createTenant('bordes-cxc');

    const norteStore = await db.store.create({
      data: { organizationId: example.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    await db.store.update({ where: { id: example.store.id }, data: { name: 'Centro' } });
    centro = await counterIn(example, example.store.id, 'ejemplo-cxc-centro', example.admin);
    norte = await counterIn(example, norteStore.id, 'ejemplo-cxc-norte');
    ids.marta = await customerIn(example, 'Marta', 'Gómez', { document: '1047392115', phone: '300 482 1937' });
    await sellOn(centro, { units: 8, dueDate: '2026-12-12', customerId: ids.marta, day: '2026-12-01' });
    await sellOn(norte, { units: 12, dueDate: '2027-01-02', customerId: ids.marta, day: '2026-12-20' });
    await sellOn(centro, { units: 5, dueDate: '2027-01-20', customerId: ids.marta, day: '2026-12-22' });

    const alphaNorteStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 9', saleNumberPrefix: 'AN' },
    });
    alphaCentro = await counterIn(alpha, alpha.store.id, 'alfa-cxc-centro', alpha.admin);
    alphaNorte = await counterIn(alpha, alphaNorteStore.id, 'alfa-cxc-norte');
    ids.rosa = await customerIn(alpha, 'Rosa', 'Díaz', { document: '45512880', phone: '3015528841' });
    ids.jorge = await customerIn(alpha, 'Jorge', 'Pineda', { phone: '3152076648' });
    ids.clavo = await customerIn(alpha, 'Ferretería', 'El Clavo');
    await sellOn(alphaCentro, { units: 30, dueDate: '2026-11-27', customerId: ids.rosa, paid: 10_000, day: '2026-11-01' });
    await sellOn(alphaNorte, { units: 15, dueDate: '2027-01-15', customerId: ids.rosa });
    const jorgeSale = await sellOn(alphaCentro, { units: 35, dueDate: '2026-12-31', customerId: ids.jorge });
    await db.salePayment.create({ data: { saleId: jorgeSale, paymentMethodId: alphaCentro.creditId, shiftId: alphaCentro.shiftId, amount: 50_000 } });
    await sellOn(alphaCentro, { units: 64, dueDate: '2026-10-02', customerId: ids.clavo, day: '2026-09-01' });
    await db.customer.update({ where: { id: ids.clavo }, data: { isActive: false } });
    await sellOn(alphaCentro, { units: 18, dueDate: '2026-12-18', customerId: null });
    await sellOn(alphaNorte, { units: 8, dueDate: '2026-12-26', customerId: null });

    const fullyPaid = await sellOn(alphaCentro, { units: 2, dueDate: '2026-12-01', customerId: ids.jorge });
    await db.salePayment.create({ data: { saleId: fullyPaid, paymentMethodId: alphaCentro.cashId, shiftId: alphaCentro.shiftId, amount: 20_000 } });
    const cancelled = await sellOn(alphaCentro, { units: 50, dueDate: '2026-12-02', customerId: ids.rosa });
    await db.sale.update({ where: { id: cancelled }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    const deleted = await sellOn(alphaCentro, { units: 50, dueDate: '2026-12-03', customerId: ids.rosa });
    await db.sale.update({ where: { id: deleted }, data: { isDeleted: true, deletedAt: new Date() } });

    edgesCounter = await counterIn(edges, edges.store.id, 'bordes-cxc-caja', edges.admin);
    const nora = await customerIn(edges, 'Nora', 'Bordes');
    edgeSales.today = await sellOn(edgesCounter, { units: 1, dueDate: '2026-12-28', customerId: nora });
    edgeSales.week = await sellOn(edgesCounter, { units: 2, dueDate: '2027-01-04', customerId: nora });
    edgeSales.eighth = await sellOn(edgesCounter, { units: 4, dueDate: '2027-01-05', customerId: nora });
    edgeSales.yesterday = await sellOn(edgesCounter, { units: 8, dueDate: '2026-12-27', customerId: nora });
  }, 150_000);

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('el propietario ve el ejemplo de referencia: $250.000, $80.000 vencidos y $120.000 en los próximos 7 días', async () => {
    const body = await receivable(example.owner);
    expect(body.store).toBeNull();
    expect(body.summary).toEqual({
      total: 250_000,
      overdue: 80_000,
      customers: 1,
      overdueCustomers: 1,
      withoutCustomer: null,
      openingBalances: null,
      upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 120_000, count: 1 },
    });
    expect(body.customers).toHaveLength(1);
    expect(body.customers[0]).toMatchObject({
      customer: { id: ids.marta, firstName: 'Marta', lastName: 'Gómez', document: '1047392115', phone: '300 482 1937', isActive: true },
      balance: 250_000,
      overdue: 80_000,
      salesCount: 3,
      oldestDueDate: '2026-12-12',
    });
  });

  it('el administrador de Centro ve $130.000: $80.000 vencidos y nada en los próximos 7 días', async () => {
    const body = await receivable(example.admin);
    expect(body.store).toEqual({ id: example.store.id, name: 'Centro' });
    expect(body.summary).toMatchObject({ total: 130_000, overdue: 80_000, upcoming: { amount: 0, count: 0 } });
    expect(body.customers).toEqual([expect.objectContaining({ balance: 130_000, overdue: 80_000, salesCount: 2, oldestDueDate: '2026-12-12' })]);
  });

  it('el administrador recibe solo lo de su tienda aunque pida otra', async () => {
    const body = await receivable(example.admin, { storeId: norte.storeId });
    expect(body.store?.id).toBe(example.store.id);
    expect(body.summary.total).toBe(130_000);
  });

  it('el propietario filtra por tienda', async () => {
    const body = await receivable(example.owner, { storeId: norte.storeId });
    expect(body.store).toEqual({ id: norte.storeId, name: 'Norte' });
    expect(body.summary).toMatchObject({ total: 120_000, overdue: 0, upcoming: { amount: 120_000, count: 1 } });
  });

  it('una tienda de otro negocio no se encuentra', async () => {
    const res = await request(app).get(RECEIVABLE).query({ storeId: beta.store.id }).set('cookie', await as(example.owner));
    expect(res.status).toBe(404);
    expect(res.body.detail).toBe('Tienda no encontrada');
  });

  it('una fila por cliente, primero lo vencido del más viejo al más nuevo, con «Sin cliente» y el desactivado', async () => {
    const body = await receivable(alpha.owner);
    expect(body.customers.map((row) => [row.customer?.firstName ?? 'Sin cliente', row.balance, row.overdue, row.salesCount, row.oldestDueDate])).toEqual([
      ['Ferretería', 640_000, 640_000, 1, '2026-10-02'],
      ['Rosa', 440_000, 290_000, 2, '2026-11-27'],
      ['Sin cliente', 260_000, 260_000, 2, '2026-12-18'],
      ['Jorge', 350_000, 0, 1, '2026-12-31'],
    ]);
    expect(body.customers[0]?.customer?.isActive).toBe(false);
    expect(body.summary).toEqual({
      total: 1_690_000,
      overdue: 1_190_000,
      customers: 4,
      overdueCustomers: 3,
      withoutCustomer: { balance: 260_000, overdue: 260_000 },
      openingBalances: null,
      upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 350_000, count: 1 },
    });
  });

  it('lo vencido es igual al total de Ventas filtrada por Vencida, con el propietario y con el administrador', async () => {
    for (const member of [alpha.owner, alpha.admin, alphaNorte.cashier]) {
      const sales = await request(app).get('/api/v1/sales').query({ status: 'OVERDUE' }).set('cookie', await as(member));
      expect(sales.status).toBe(200);
      expect((await receivable(member)).summary.overdue).toBe(sales.body.overdue.total);
    }
  });

  it('si un cliente debe en dos tiendas, el administrador ve solo la parte de la suya', async () => {
    const centroView = await receivable(alpha.admin);
    const norteView = await receivable(alphaNorte.cashier);
    expect(centroView.customers.find((row) => row.customer?.id === ids.rosa)).toMatchObject({ balance: 290_000, salesCount: 1 });
    expect(norteView.customers.find((row) => row.customer?.id === ids.rosa)).toMatchObject({ balance: 150_000, overdue: 0, salesCount: 1 });
    expect(norteView.customers.map((row) => row.customer?.firstName ?? 'Sin cliente')).toEqual(['Sin cliente', 'Rosa']);
  });

  it.each([
    ['nombre', 'rosa', ['Rosa']],
    ['apellido sin tilde', 'diaz', ['Rosa']],
    ['documento', '45512', ['Rosa']],
    ['teléfono con espacios', '315 207', ['Jorge']],
    ['Sin cliente', 'sin cliente', ['Sin cliente']],
    ['sin coincidencias', 'nadie', []],
  ])('busca por %s sin cambiar los totales', async (_name, search, expected) => {
    const body = await receivable(alpha.owner, { search });
    expect(body.customers.map((row) => row.customer?.firstName ?? 'Sin cliente')).toEqual(expected);
    expect(body.summary.total).toBe(1_690_000);
  });

  it('un negocio sin nada por cobrar recibe todo en cero y ninguna fila, sin ver lo de otros negocios', async () => {
    const body = await receivable(beta.owner);
    expect(body.summary).toMatchObject({ total: 0, overdue: 0, customers: 0, overdueCustomers: 0, upcoming: { amount: 0, count: 0 } });
    expect(body.customers).toEqual([]);
  });

  describe('bordes de los días de Colombia', () => {
    const at = (iso: string) => vi.setSystemTime(new Date(iso));
    afterAll(() => vi.setSystemTime(NOW));

    it('lo que vence hoy no está vencido; hoy+7 entra en los próximos 7 días y hoy+8 no', async () => {
      at('2026-12-28T10:00:00-05:00');
      const { summary } = await receivable(edges.owner);
      expect(summary).toMatchObject({ total: 150_000, overdue: 80_000, upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 30_000, count: 2 } });
    });

    it('a las 11:30 p. m. de Colombia, cuando en UTC ya es el 29, sigue siendo el 28', async () => {
      at('2026-12-28T23:30:00-05:00');
      const { summary } = await receivable(edges.owner);
      expect(summary).toMatchObject({ overdue: 80_000, upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 30_000, count: 2 } });
    });

    it('a las 12:30 a. m. del 29 lo de ayer pasa a vencido y entra el día 8', async () => {
      at('2026-12-29T00:30:00-05:00');
      const { summary } = await receivable(edges.owner);
      expect(summary).toMatchObject({ overdue: 90_000, upcoming: { from: '2026-12-29', to: '2027-01-05', amount: 60_000, count: 2 } });
    });

    it('un abono borrado vuelve a sumar al saldo', async () => {
      at('2026-12-28T10:00:00-05:00');
      const payment = await db.salePayment.create({
        data: { saleId: edgeSales.yesterday, paymentMethodId: edgesCounter.cashId, shiftId: edgesCounter.shiftId, amount: 30_000 },
      });
      expect((await receivable(edges.owner)).summary).toMatchObject({ total: 120_000, overdue: 50_000 });
      await db.salePayment.update({ where: { id: payment.id }, data: { isDeleted: true, deletedAt: new Date() } });
      expect((await receivable(edges.owner)).summary).toMatchObject({ total: 150_000, overdue: 80_000 });
    });

    it('el Aviso de vencimientos saca sus montos del mismo cálculo', async () => {
      for (const iso of ['2026-12-28T10:00:00-05:00', '2026-12-29T00:30:00-05:00']) {
        at(iso);
        const { summary } = await receivable(edges.owner);
        const notice = receivablesDue(await loadDueReceivables(db, edges.organization.id, new Date()), new Date());
        expect(notice.overdue.total).toBe(summary.overdue);
        expect(notice.upcoming.total).toBe(summary.upcoming.amount);
        expect(notice.upcoming.sales).toBe(summary.upcoming.count);
      }
    });
  });

  it('sin sesión responde 401', async () => {
    expect((await request(app).get(RECEIVABLE)).status).toBe(401);
  });
});
