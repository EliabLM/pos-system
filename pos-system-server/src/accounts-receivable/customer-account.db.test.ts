import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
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
  transferId: string;
  creditId: string;
  shiftId: string;
}

interface Account {
  customer: { id: string; firstName: string; lastName: string; document: string | null; documentType: string | null; phone: string | null; isActive: boolean; createdAt: string } | null;
  store: { id: string; name: string } | null;
  summary: { balance: number; overdue: number; salesCount: number; storesCount: number; upcoming: { from: string; to: string; amount: number; count: number } };
  debts: { kind: string; openingBalanceId: string | null; saleId: string | null; saleNumber: string | null; saleDate: string; dueDate: string | null; total: number; paid: number; balance: number; state: string; store: { id: string; name: string } }[];
  payments: { id: string; paymentDate: string; amount: number; paymentMethod: { id: string; name: string; type: string }; sale: { id: string; saleNumber: string }; store: { id: string; name: string } }[];
}

describe('cuentas por cobrar: ver la cuenta de un cliente (#898)', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let example: Tenant;
  let other: Tenant;
  let beta: Tenant;
  let centro: Counter;
  let norte: Counter;
  let sur: Counter;
  let otherCentro: Counter;
  let contract: OpenApiDocument;
  const ids = {} as Record<'marta' | 'pedro' | 'clavo' | 'nadie' | 'ajeno', string>;
  const sales = {} as Record<'v1' | 'v2' | 'v3' | 'sinA' | 'sinB' | 'clavo' | 'pedro', string>;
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
    const transfer = await db.paymentMethod.create({ data: { organizationId, name: `Transferencia ${label}`, type: 'TRANSFER' } });
    const credit = await db.paymentMethod.create({ data: { organizationId, name: `Fiado ${label}`, type: 'CREDIT' } });
    return {
      cashier: member,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      transferId: transfer.id,
      creditId: credit.id,
      shiftId: opened.body.id as string,
    };
  };

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string, extra: { document?: string; phone?: string } = {}) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, documentType: 'CC', ...extra } })).id;

  const sellOn = async (
    counter: Counter,
    { units, dueDate, customerId, day }: { units: number; dueDate: string; customerId: string | null; day: string },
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
        payments: [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    if (placeholder) await db.sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    return res.body.id as string;
  };

  const payOn = (counter: Counter, saleId: string, amount: number, paymentDate: string, methodId = counter.cashId) =>
    db.salePayment.create({ data: { saleId, paymentMethodId: methodId, shiftId: counter.shiftId, amount, paymentDate: new Date(`${paymentDate}T11:00:00-05:00`) } });

  const accountOf = async (member: Member, path: string) => {
    const res = await request(app).get(`${RECEIVABLE}/${path}`).set('cookie', await as(member));
    expect(res.status, res.text).toBe(200);
    assertMatchesContract(contract, res, 'get', `${RECEIVABLE}/${path.startsWith('customers/') ? 'customers/{id}' : path}`);
    return res.body as Account;
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    example = await fixtures.createTenant('ejemplo-cuenta');
    other = await fixtures.createTenant('otro-cuenta');
    beta = await fixtures.createTenant('beta-cuenta');

    const norteStore = await db.store.create({
      data: { organizationId: example.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    const surStore = await db.store.create({
      data: { organizationId: example.organization.id, name: 'Sur', address: 'Calle 3', saleNumberPrefix: 'S' },
    });
    await db.store.update({ where: { id: example.store.id }, data: { name: 'Centro' } });
    centro = await counterIn(example, example.store.id, 'cuenta-centro', example.admin);
    norte = await counterIn(example, norteStore.id, 'cuenta-norte');
    sur = await counterIn(example, surStore.id, 'cuenta-sur');

    ids.marta = await customerIn(example, 'Marta', 'Gómez', { document: '1047392115', phone: '300 482 1937' });
    ids.pedro = await customerIn(example, 'Pedro', 'Ruiz');
    ids.clavo = await customerIn(example, 'Ferretería', 'El Clavo', { phone: '310 448 2190' });
    ids.nadie = await customerIn(example, 'Nadie', 'Debe');
    sales.v1 = await sellOn(centro, { units: 18, dueDate: '2026-12-12', customerId: ids.marta, day: '2026-11-28' });
    sales.v2 = await sellOn(norte, { units: 12, dueDate: '2027-01-02', customerId: ids.marta, day: '2026-12-18' });
    sales.v3 = await sellOn(centro, { units: 5, dueDate: '2027-01-20', customerId: ids.marta, day: '2026-12-23' });
    await payOn(centro, sales.v1, 100_000, '2026-12-05');
    await payOn(centro, sales.v1, 15_000, '2026-12-06', centro.creditId);

    sales.pedro = await sellOn(centro, { units: 4, dueDate: '2026-12-10', customerId: ids.pedro, day: '2026-12-01' });
    await payOn(centro, sales.pedro, 40_000, '2026-12-08');
    const settled = await sellOn(centro, { units: 3, dueDate: '2026-12-15', customerId: ids.marta, day: '2026-12-02' });
    await payOn(centro, settled, 30_000, '2026-12-09', centro.transferId);
    const cancelled = await sellOn(centro, { units: 50, dueDate: '2026-12-02', customerId: ids.marta, day: '2026-11-20' });
    await payOn(centro, cancelled, 1_000, '2026-11-21');
    await db.sale.update({ where: { id: cancelled }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    const deleted = await sellOn(centro, { units: 50, dueDate: '2026-12-03', customerId: ids.marta, day: '2026-11-21' });
    await db.sale.update({ where: { id: deleted }, data: { isDeleted: true, deletedAt: new Date() } });
    const removedPayment = await sellOn(centro, { units: 6, dueDate: '2027-02-01', customerId: ids.pedro, day: '2026-12-10' });
    const gone = await payOn(centro, removedPayment, 5_000, '2026-12-11');
    await db.salePayment.update({ where: { id: gone.id }, data: { isDeleted: true, deletedAt: new Date() } });

    sales.clavo = await sellOn(centro, { units: 64, dueDate: '2026-10-02', customerId: ids.clavo, day: '2026-09-01' });
    await db.customer.update({ where: { id: ids.clavo }, data: { isActive: false } });

    sales.sinA = await sellOn(centro, { units: 18, dueDate: '2026-12-18', customerId: null, day: '2026-11-18' });
    sales.sinB = await sellOn(norte, { units: 8, dueDate: '2026-12-26', customerId: null, day: '2026-11-25' });
    await payOn(norte, sales.sinB, 5_000, '2026-12-01', norte.transferId);

    otherCentro = await counterIn(other, other.store.id, 'otro-cuenta-centro', other.admin);
    ids.ajeno = await customerIn(other, 'Ajena', 'Cliente');
    await sellOn(otherCentro, { units: 7, dueDate: '2026-12-01', customerId: ids.ajeno, day: '2026-11-01' });
  }, 150_000);

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('el propietario abre a Marta: $250.000, $80.000 vencidos, $120.000 en 7 días, sus tres ventas y su abono', async () => {
    const account = await accountOf(example.owner, `customers/${ids.marta}`);
    expect(account.store).toBeNull();
    expect(account.customer).toMatchObject({ id: ids.marta, firstName: 'Marta', lastName: 'Gómez', document: '1047392115', documentType: 'CC', phone: '300 482 1937', isActive: true });
    expect(account.customer?.createdAt).toMatch(/^2026-12-28T/);
    expect(account.summary).toEqual({
      balance: 250_000,
      overdue: 80_000,
      salesCount: 3,
      openingBalancesCount: 0,
      storesCount: 2,
      upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 120_000, count: 1 },
    });
    expect(account.debts).toEqual([
      { kind: 'SALE', openingBalanceId: null, saleId: sales.v1, saleNumber: expect.any(String), saleDate: '2026-11-28', dueDate: '2026-12-12', total: 180_000, paid: 100_000, balance: 80_000, state: 'OVERDUE', store: { id: example.store.id, name: 'Centro' } },
      { kind: 'SALE', openingBalanceId: null, saleId: sales.v2, saleNumber: expect.any(String), saleDate: '2026-12-18', dueDate: '2027-01-02', total: 120_000, paid: 0, balance: 120_000, state: 'UPCOMING', store: { id: norte.storeId, name: 'Norte' } },
      { kind: 'SALE', openingBalanceId: null, saleId: sales.v3, saleNumber: expect.any(String), saleDate: '2026-12-23', dueDate: '2027-01-20', total: 50_000, paid: 0, balance: 50_000, state: 'LATER', store: { id: example.store.id, name: 'Centro' } },
    ]);
  });

  it('los abonos traen fecha, medio de pago y venta, del más reciente al más viejo, sin el medio Crédito ni los borrados ni los de ventas anuladas', async () => {
    const account = await accountOf(example.owner, `customers/${ids.marta}`);
    expect(account.payments.map((payment) => [payment.paymentDate.slice(0, 10), payment.amount, payment.paymentMethod.type, payment.sale.id, payment.store.name])).toEqual([
      ['2026-12-09', 30_000, 'TRANSFER', expect.any(String), 'Centro'],
      ['2026-12-05', 100_000, 'CASH', sales.v1, 'Centro'],
    ]);
    expect(account.payments[1]?.sale.saleNumber).toBe(account.debts[0]?.saleNumber);
  });

  it('un abono borrado no cuenta: la cuenta de Pedro suma su venta completa y no lista el abono borrado', async () => {
    const account = await accountOf(example.owner, `customers/${ids.pedro}`);
    expect(account.summary).toMatchObject({ balance: 60_000, overdue: 0, salesCount: 1 });
    expect(account.debts.map((debt) => [debt.total, debt.paid, debt.balance, debt.state])).toEqual([[60_000, 0, 60_000, 'LATER']]);
    expect(account.payments.map((payment) => payment.amount)).toEqual([40_000]);
  });

  it('un administrador sin tienda asignada recibe 403 en las dos cuentas', async () => {
    const lost = await fixtures.createUser('cuenta-sin-tienda');
    await db.membership.create({ data: { userId: lost.id, organizationId: example.organization.id, role: 'ADMIN' } });
    for (const path of [`customers/${ids.marta}`, 'without-customer']) {
      const res = await request(app).get(`${RECEIVABLE}/${path}`).set('cookie', await as(lost));
      expect(res.status).toBe(403);
    }
  });

  it('el saldo es el de la fila de la lista y el de GET /customers/{id}/balance', async () => {
    for (const member of [example.owner, example.admin, norte.cashier]) {
      const list = await request(app).get(RECEIVABLE).set('cookie', await as(member));
      const row = (list.body.customers as { customer: { id: string } | null; balance: number; overdue: number; salesCount: number }[]).find((entry) => entry.customer?.id === ids.marta);
      const account = await accountOf(member, `customers/${ids.marta}`);
      expect(account.summary).toMatchObject({ balance: row?.balance, overdue: row?.overdue, salesCount: row?.salesCount });
      const detail = await request(app).get(`/api/v1/customers/${ids.marta}/balance`).set('cookie', await as(member));
      expect(detail.body.balance).toBe(account.summary.balance);
    }
  });

  it('el administrador de Centro ve $130.000 y solo las ventas y los abonos de su tienda', async () => {
    const account = await accountOf(example.admin, `customers/${ids.marta}`);
    expect(account.store).toEqual({ id: example.store.id, name: 'Centro' });
    expect(account.summary).toEqual({ balance: 130_000, overdue: 80_000, salesCount: 2, openingBalancesCount: 0, storesCount: 1, upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 0, count: 0 } });
    expect(account.debts.map((debt) => [debt.saleId, debt.balance])).toEqual([[sales.v1, 80_000], [sales.v3, 50_000]]);
    expect(account.payments.every((payment) => payment.store.id === example.store.id)).toBe(true);
  });

  it('el administrador de Norte ve solo los $120.000 de su tienda', async () => {
    const account = await accountOf(norte.cashier, `customers/${ids.marta}`);
    expect(account.summary).toMatchObject({ balance: 120_000, overdue: 0, salesCount: 1, upcoming: { amount: 120_000, count: 1 } });
    expect(account.payments).toEqual([]);
  });

  it('si el cliente no debe en la tienda del administrador, no ve ninguna cifra de otra', async () => {
    const account = await accountOf(sur.cashier, `customers/${ids.marta}`);
    expect(account.store).toEqual({ id: sur.storeId, name: 'Sur' });
    expect(account.summary).toEqual({ balance: 0, overdue: 0, salesCount: 0, openingBalancesCount: 0, storesCount: 0, upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 0, count: 0 } });
    expect(account.debts).toEqual([]);
    expect(account.payments).toEqual([]);
    expect(account.customer?.id).toBe(ids.marta);
  });

  it('un cliente sin deudas responde en ceros', async () => {
    const account = await accountOf(example.owner, `customers/${ids.nadie}`);
    expect(account.summary).toMatchObject({ balance: 0, overdue: 0, salesCount: 0 });
    expect(account.debts).toEqual([]);
  });

  it('un cliente desactivado se ve mientras deba', async () => {
    const account = await accountOf(example.owner, `customers/${ids.clavo}`);
    expect(account.customer).toMatchObject({ firstName: 'Ferretería', isActive: false });
    expect(account.summary).toMatchObject({ balance: 640_000, overdue: 640_000, salesCount: 1 });
  });

  it('«Sin cliente» abre sus ventas viejas, cada una con su tienda y sus abonos', async () => {
    const account = await accountOf(example.owner, 'without-customer');
    expect(account.customer).toBeNull();
    expect(account.summary).toMatchObject({ balance: 255_000, overdue: 255_000, salesCount: 2, storesCount: 2 });
    expect(account.debts.map((debt) => [debt.saleId, debt.total, debt.paid, debt.balance, debt.store.name])).toEqual([
      [sales.sinA, 180_000, 0, 180_000, 'Centro'],
      [sales.sinB, 80_000, 5_000, 75_000, 'Norte'],
    ]);
    expect(account.payments.map((payment) => [payment.sale.id, payment.amount])).toEqual([[sales.sinB, 5_000]]);
  });

  it('«Sin cliente» coincide con su fila de la lista y el administrador ve solo su tienda', async () => {
    const list = await request(app).get(RECEIVABLE).set('cookie', await as(example.owner));
    expect(list.body.summary.withoutCustomer).toEqual({ balance: 255_000, overdue: 255_000 });
    const centroView = await accountOf(example.admin, 'without-customer');
    expect(centroView.summary).toMatchObject({ balance: 180_000, salesCount: 1, storesCount: 1 });
    expect(centroView.payments).toEqual([]);
    const surView = await accountOf(sur.cashier, 'without-customer');
    expect(surView.summary).toMatchObject({ balance: 0, salesCount: 0 });
  });

  it('un cliente de otro negocio no se encuentra, ni con id inventado', async () => {
    for (const member of [example.owner, example.admin]) {
      const foreign = await request(app).get(`${RECEIVABLE}/customers/${ids.ajeno}`).set('cookie', await as(member));
      expect(foreign.status).toBe(404);
      const unknown = await request(app).get(`${RECEIVABLE}/customers/${randomUUID()}`).set('cookie', await as(member));
      expect(unknown.status).toBe(404);
    }
    const backwards = await request(app).get(`${RECEIVABLE}/customers/${ids.marta}`).set('cookie', await as(beta.owner));
    expect(backwards.status).toBe(404);
  });

  it('el otro negocio ve lo suyo y nada del primero en «Sin cliente»', async () => {
    const account = await accountOf(other.owner, `customers/${ids.ajeno}`);
    expect(account.summary).toMatchObject({ balance: 70_000, overdue: 70_000, salesCount: 1 });
    const orphan = await accountOf(other.owner, 'without-customer');
    expect(orphan.summary).toMatchObject({ balance: 0, salesCount: 0 });
  });

  it('un id que no es un UUID responde 422 y sin sesión 401', async () => {
    const bad = await request(app).get(`${RECEIVABLE}/customers/no-es-uuid`).set('cookie', await as(example.owner));
    expect(bad.status).toBe(422);
    expect((await request(app).get(`${RECEIVABLE}/customers/${ids.marta}`)).status).toBe(401);
    expect((await request(app).get(`${RECEIVABLE}/without-customer`)).status).toBe(401);
  });

  it('un abono nuevo baja el saldo de la cuenta y de la lista a la vez', async () => {
    await payOn(norte, sales.v2, 20_000, '2026-12-28');
    const account = await accountOf(example.owner, `customers/${ids.marta}`);
    expect(account.summary).toMatchObject({ balance: 230_000, upcoming: { amount: 100_000 } });
    const list = await request(app).get(RECEIVABLE).set('cookie', await as(example.owner));
    expect((list.body.customers as { customer: { id: string } | null; balance: number }[]).find((row) => row.customer?.id === ids.marta)?.balance).toBe(230_000);
  });
});
