import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import { connectAssistant, cursorIn, fakeMetadataTransport, idIn, listenFirst } from '../test/assistant.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

interface Answer {
  text: string;
  data: Record<string, unknown>;
  isError: boolean;
}

interface Row {
  id: string | null;
  name: string;
  balance: number;
  overdue: number;
  salesCount: number;
  openingBalancesCount: number;
  oldestDueDate: string | null;
}

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  shiftId: string;
}

describe('asistente por MCP: cuentas por cobrar (#906)', { timeout: 90_000 }, () => {
  const metadata = fakeMetadataTransport();
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let server: ReturnType<typeof createApp>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  const clients: Client[] = [];
  const connections = new Map<string, Client>();
  const today = businessDayKey(new Date());
  const day = (offset: number) => addDaysToBusinessDay(today, offset);
  const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const ids = {} as Record<'marta' | 'pedro' | 'lucia' | 'ofBeta', string>;

  const as = async (member: Member, operate = false) => {
    const key = `${member.email}:${operate}`;
    const cached = connections.get(key);
    if (cached) return cached;
    const { client } = await connectAssistant(api.url, { email: member.email, operate });
    if (!client) throw new Error('sin cliente');
    clients.push(client);
    connections.set(key, client);
    return client;
  };

  const call = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
    const result = await client.callTool({ name, arguments: args });
    return {
      text: result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n'),
      data: (result.structuredContent ?? {}) as Record<string, unknown>,
      isError: result.isError === true,
    };
  };

  const db = () => fixtures.db;

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string, data: Record<string, unknown> = {}) =>
    (await db().customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, ...data } })).id;

  const counterIn = async (tenant: Tenant, storeId: string, cashier: Member, label: string): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const cookie = await signIn(server, cashier.email);
    const caja = await db().cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(server)
      .post('/api/v1/shifts')
      .set('cookie', cookie)
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`turno ${opened.status}: ${opened.text}`);
    const product = await db().product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 2_500, currentStock: 10_000 },
    });
    const seller = await db().seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db().paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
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

  const sell = async (
    counter: Counter,
    { units, due, customerId, paid = 0 }: { units: number; due: number; customerId: string | null; paid?: number },
  ) => {
    const placeholder = customerId
      ? null
      : (await db().customer.create({ data: { organizationId: counter.organizationId, firstName: 'Antes', lastName: randomUUID() } })).id;
    const res = await request(server)
      .post('/api/v1/sales')
      .set('cookie', await signIn(server, counter.cashier.email))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId: customerId ?? placeholder,
        status: 'CREDIT',
        dueDate: day(due),
        items: [{ productId: counter.productId, quantity: units }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      });
    if (res.status !== 201) throw new Error(`venta ${res.status}: ${res.text}`);
    if (placeholder) await db().sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    return res.body as { id: string; saleNumber: string };
  };

  const opening = async (counter: Counter, customerId: string, amount: number, due: number, paid = 0) => {
    const balance = await db().customerOpeningBalance.create({
      data: {
        organizationId: counter.organizationId,
        customerId,
        storeId: counter.storeId,
        amount,
        dueDate: asDate(day(due)),
        createdById: counter.cashier.id,
      },
    });
    if (paid > 0) {
      await db().salePayment.create({
        data: { customerOpeningBalanceId: balance.id, paymentMethodId: counter.cashId, shiftId: counter.shiftId, amount: paid },
      });
    }
    return balance;
  };

  const fromApi = async <Body>(member: Member, path: string): Promise<Body> => {
    const res = await request(server).get(path).set('cookie', await signIn(server, member.email));
    if (res.status !== 200) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body as Body;
  };

  beforeAll(async () => {
    api = await listenFirst();
    server = createApp({ apiUrl: api.url, fetchClientMetadata: metadata.fetchClientMetadata });
    api.serve(server);
    fixtures = createTenantFixtures(server);
    alpha = await fixtures.createTenant('mcp-cxc-alfa');
    beta = await fixtures.createTenant('mcp-cxc-beta');

    await db().store.update({ where: { id: alpha.store.id }, data: { name: 'Centro' } });
    const norte = await db().store.create({
      data: { organizationId: alpha.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    const norteCashier = await fixtures.createUser('mcp-cxc-norte');
    await db().membership.create({
      data: { userId: norteCashier.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: norte.id },
    });
    const centro = await counterIn(alpha, alpha.store.id, alpha.admin, 'centro');
    const norteCounter = await counterIn(alpha, norte.id, norteCashier, 'norte');
    const betaCounter = await counterIn(beta, beta.store.id, beta.admin, 'beta');

    ids.marta = await customerIn(alpha, 'Marta', 'Gómez', { documentType: 'CC', document: '52111222', phone: '3001112233' });
    ids.pedro = await customerIn(alpha, 'Pedro', 'Ruiz', { documentType: 'CC', document: '79333444' });
    ids.lucia = await customerIn(alpha, 'Lucía', 'Sin Deuda');
    ids.ofBeta = await customerIn(beta, 'Cliente', 'de Beta');

    await sell(centro, { units: 4, due: -10, customerId: ids.marta });
    await sell(norteCounter, { units: 8, due: 3, customerId: ids.marta, paid: 5_000 });
    await opening(norteCounter, ids.marta, 50_000, 30, 10_000);
    await sell(centro, { units: 6, due: 20, customerId: ids.pedro });
    await opening(centro, ids.pedro, 30_000, -5);
    await sell(centro, { units: 2, due: -1, customerId: null });
    await sell(betaCounter, { units: 311, due: -2, customerId: ids.ofBeta });
  }, 120_000);

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  it('es una herramienta de solo lectura que el permiso Consultar ya ve, también al administrador', async () => {
    for (const member of [alpha.owner, alpha.admin]) {
      const { tools } = await (await as(member)).listTools();
      expect(tools.find((tool) => tool.name === 'cuentas_por_cobrar')?.annotations).toMatchObject({ readOnlyHint: true });
    }
  });

  it('el propietario recibe el total, lo vencido, los próximos 7 días y los clientes, con las cifras de la pantalla', async () => {
    const answer = await call(await as(alpha.owner), 'cuentas_por_cobrar');

    expect(answer.isError).toBe(false);
    expect(answer.data).toMatchObject({
      total: 115_000,
      overdue: 45_000,
      overdueCustomers: 3,
      customers: 3,
      withoutCustomer: { balance: 5_000, overdue: 5_000 },
      openingBalances: { balance: 70_000, overdue: 30_000, count: 2 },
      upcoming: { amount: 15_000, count: 1, from: today, to: day(7) },
      store: null,
      nextCursor: null,
    });
    const rows = answer.data.rows as Row[];
    expect(rows.map(({ name, balance, overdue, salesCount, openingBalancesCount, oldestDueDate }) => ({ name, balance, overdue, salesCount, openingBalancesCount, oldestDueDate }))).toEqual([
      { name: 'Marta Gómez', balance: 65_000, overdue: 10_000, salesCount: 2, openingBalancesCount: 1, oldestDueDate: day(-10) },
      { name: 'Pedro Ruiz', balance: 45_000, overdue: 30_000, salesCount: 1, openingBalancesCount: 1, oldestDueDate: day(-5) },
      { name: 'Sin cliente', balance: 5_000, overdue: 5_000, salesCount: 1, openingBalancesCount: 0, oldestDueDate: day(-1) },
    ]);
    expect(rows[2]?.id).toBeNull();
    expect(rows[0]).not.toHaveProperty('document');
    expect(rows[0]).not.toHaveProperty('phone');
    expect(answer.text).not.toContain('52111222');
    expect(answer.text).toContain('$115.000');
    expect(answer.text).toContain('$45.000');
    expect(answer.text).toContain('$15.000');
    expect(answer.text).toContain('Marta Gómez');
    expect(answer.text).toContain('saldos iniciales');
  });

  it('las cifras son las de la API de Cuentas por cobrar, de cada rol', async () => {
    type Screen = {
      summary: { total: number; overdue: number; customers: number; overdueCustomers: number; upcoming: { amount: number; count: number } };
      customers: { customer: { id: string } | null; balance: number; overdue: number }[];
    };
    for (const member of [alpha.owner, alpha.admin, beta.owner]) {
      const answer = await call(await as(member), 'cuentas_por_cobrar');
      const screen = await fromApi<Screen>(member, '/api/v1/accounts-receivable');
      expect(answer.data).toMatchObject({
        total: screen.summary.total,
        overdue: screen.summary.overdue,
        customers: screen.summary.customers,
        overdueCustomers: screen.summary.overdueCustomers,
        upcoming: { amount: screen.summary.upcoming.amount, count: screen.summary.upcoming.count },
      });
      expect((answer.data.rows as Row[]).map((row) => [row.id, row.balance, row.overdue])).toEqual(
        screen.customers.map((row) => [row.customer?.id ?? null, row.balance, row.overdue]),
      );
    }
  });

  it('el administrador recibe solo lo de su tienda', async () => {
    const answer = await call(await as(alpha.admin), 'cuentas_por_cobrar');

    expect(answer.isError).toBe(false);
    expect(answer.data).toMatchObject({
      total: 60_000,
      overdue: 45_000,
      overdueCustomers: 3,
      customers: 3,
      upcoming: { amount: 0, count: 0 },
      openingBalances: { balance: 30_000, overdue: 30_000, count: 1 },
      store: { name: 'Centro' },
    });
    expect((answer.data.rows as Row[]).map((row) => [row.name, row.balance])).toEqual([
      ['Marta Gómez', 10_000],
      ['Pedro Ruiz', 45_000],
      ['Sin cliente', 5_000],
    ]);
    expect(answer.text).toContain('Centro');
    expect(answer.text).not.toContain('Norte');
    expect(answer.text).not.toContain('$115.000');
  });

  it('busca por nombre, documento o teléfono y no cambia las cifras del resumen', async () => {
    const owner = await as(alpha.owner);
    const byName = await call(owner, 'cuentas_por_cobrar', { search: 'marta' });
    expect((byName.data.rows as Row[]).map((row) => row.name)).toEqual(['Marta Gómez']);
    expect(byName.data).toMatchObject({ total: 115_000, overdue: 45_000 });
    const byPhone = await call(owner, 'cuentas_por_cobrar', { search: '300 111 2233' });
    expect((byPhone.data.rows as Row[]).map((row) => row.name)).toEqual(['Marta Gómez']);
    const none = await call(owner, 'cuentas_por_cobrar', { search: 'Nadie' });
    expect(none.data.rows).toEqual([]);
    expect(none.text).toContain('Nadie');
  });

  it('pagina los clientes con un cursor sin repetir ni perder ninguno', async () => {
    const owner = await as(alpha.owner);
    const first = await call(owner, 'cuentas_por_cobrar', { limit: 2 });
    expect((first.data.rows as Row[]).map((row) => row.name)).toEqual(['Marta Gómez', 'Pedro Ruiz']);
    expect(first.data.nextCursor).toEqual(expect.any(String));
    expect(first.data).toMatchObject({ total: 115_000 });
    const second = await call(owner, 'cuentas_por_cobrar', { limit: 2, cursor: cursorIn(first.text) });
    expect((second.data.rows as Row[]).map((row) => row.name)).toEqual(['Sin cliente']);
    expect(second.data.nextCursor).toBeNull();
    const bad = await call(owner, 'cuentas_por_cobrar', { cursor: 'basura' });
    expect(bad.isError).toBe(true);
  });

  it('no mezcla otra organización', async () => {
    const mine = await call(await as(alpha.owner), 'cuentas_por_cobrar');
    expect(mine.text).not.toContain('de Beta');
    const theirs = await call(await as(beta.owner), 'cuentas_por_cobrar');
    expect(theirs.data).toMatchObject({ total: 777_500, customers: 1, overdue: 777_500 });
    expect((theirs.data.rows as Row[]).map((row) => row.name)).toEqual(['Cliente de Beta']);
    expect(theirs.text).not.toContain('Marta');
  });

  it('un negocio sin deudas lo dice', async () => {
    const empty = await fixtures.createTenant('mcp-cxc-vacia');
    const answer = await call(await as(empty.owner), 'cuentas_por_cobrar');
    expect(answer.isError).toBe(false);
    expect(answer.data).toMatchObject({ total: 0, overdue: 0, customers: 0, rows: [] });
    expect(answer.text).toContain('Nadie te debe');
  });

  it('dice que solo consulta: no reparte abonos ni crea saldos iniciales', async () => {
    const owner = await as(alpha.owner, true);
    const { tools } = await owner.listTools();
    const tool = tools.find((candidate) => candidate.name === 'cuentas_por_cobrar');
    expect(tool?.description).toMatch(/no reparte abonos/i);
    expect(tool?.description).toMatch(/ni crea saldos iniciales/i);
    const names = tools.map((candidate) => candidate.name);
    expect(names.filter((name) => /reparti|saldo_inicial|saldos_iniciales/.test(name))).toEqual([]);
    const answer = await call(owner, 'cuentas_por_cobrar');
    expect(answer.text).toContain('no reparto abonos ni creo saldos iniciales');
  });

  describe('detalle_cliente con saldos iniciales', () => {
    interface Detail {
      balance: number;
      overdueBalance: number;
      creditSalesCount: number;
      creditSales: { kind: string; saleNumber: string | null; store: string; total: number; balance: number; overdue: boolean; dueDate: string | null }[];
      payments: { amount: number; saleNumber: string | null; kind: string }[];
    }
    const detail = async (member: Member, customerId: string) => {
      const answer = await call(await as(member), 'detalle_cliente', { customerId });
      return { ...answer, data: answer.data as unknown as Detail };
    };

    it('el saldo del propietario suma sus ventas y sus saldos iniciales, con lo vencido', async () => {
      const { data, text } = await detail(alpha.owner, ids.marta);

      expect(data).toMatchObject({ balance: 65_000, overdueBalance: 10_000, creditSalesCount: 3 });
      expect(data.creditSales.map(({ kind, balance, overdue, dueDate, store }) => ({ kind, balance, overdue, dueDate, store }))).toEqual([
        { kind: 'SALE', balance: 10_000, overdue: true, dueDate: day(-10), store: 'Centro' },
        { kind: 'SALE', balance: 15_000, overdue: false, dueDate: day(3), store: 'Norte' },
        { kind: 'OPENING_BALANCE', balance: 40_000, overdue: false, dueDate: day(30), store: 'Norte' },
      ]);
      expect(data.payments).toHaveLength(2);
      expect(data.payments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ amount: 10_000, saleNumber: null, kind: 'OPENING_BALANCE' }),
          expect.objectContaining({ amount: 5_000, saleNumber: expect.any(String), kind: 'SALE' }),
        ]),
      );
      expect(text).toContain('Saldo por cobrar: $65.000');
      expect(text).toContain('Saldo inicial');
      expect(text).toContain('$40.000');
    });

    it('el administrador solo cuenta lo de su tienda, también en los saldos iniciales', async () => {
      const marta = await detail(alpha.admin, ids.marta);
      expect(marta.data).toMatchObject({ balance: 10_000, overdueBalance: 10_000, creditSalesCount: 1 });
      const pedro = await detail(alpha.admin, ids.pedro);
      expect(pedro.data).toMatchObject({ balance: 45_000, overdueBalance: 30_000, creditSalesCount: 2 });
      expect(pedro.data.creditSales.map((line) => line.kind)).toEqual(['OPENING_BALANCE', 'SALE']);
    });

    it('un cliente sin deudas queda en cero y uno de otra organización no existe', async () => {
      const none = await detail(alpha.owner, ids.lucia);
      expect(none.data).toMatchObject({ balance: 0, creditSales: [], payments: [] });
      expect(none.text).toContain('No debe nada');
      const foreign = await call(await as(alpha.owner), 'detalle_cliente', { customerId: ids.ofBeta });
      expect(foreign.isError).toBe(true);
      expect(foreign.text).not.toContain('777');
    });

    it('la lista de clientes da el mismo saldo que su detalle', async () => {
      const list = await call(await as(alpha.owner), 'cuentas_por_cobrar', { search: 'Pedro' });
      const [row] = list.data.rows as Row[];
      const id = idIn(list.text, 'Pedro Ruiz');
      expect(id).toBe(row?.id);
      const one = await detail(alpha.owner, id);
      expect(one.data.balance).toBe(row?.balance);
      expect(one.data.overdueBalance).toBe(row?.overdue);
    });
  });

  describe('el cursor sigue al último cliente y no a una posición', () => {
    it('si un cliente de la primera página termina de pagar, la segunda no pierde ni repite a nadie', async () => {
      const owner = await as(alpha.owner);
      const first = await call(owner, 'cuentas_por_cobrar', { limit: 1 });
      expect((first.data.rows as Row[]).map((row) => row.name)).toEqual(['Marta Gómez']);
      expect(first.data.nextCursor).toEqual(expect.any(String));

      await db().sale.updateMany({ where: { customerId: ids.marta }, data: { status: 'PAID' } });
      await db().customerOpeningBalance.updateMany({ where: { customerId: ids.marta }, data: { isDeleted: true, deletedAt: new Date() } });

      const second = await call(owner, 'cuentas_por_cobrar', { limit: 5, cursor: cursorIn(first.text) });
      expect((second.data.rows as Row[]).map((row) => [row.name, row.balance])).toEqual([
        ['Pedro Ruiz', 45_000],
        ['Sin cliente', 5_000],
      ]);
      expect(second.data).toMatchObject({ total: 50_000, customers: 2, nextCursor: null });
    });

    it('una página vacía sin búsqueda dice que no hay más, sin «undefined»', async () => {
      const owner = await as(alpha.owner);
      const list = await call(owner, 'cuentas_por_cobrar', { limit: 1 });
      expect((list.data.rows as Row[]).map((row) => row.name)).toEqual(['Pedro Ruiz']);
      const last = await call(owner, 'cuentas_por_cobrar', { limit: 1, cursor: cursorIn(list.text) });
      expect((last.data.rows as Row[]).map((row) => row.name)).toEqual(['Sin cliente']);
      expect(last.data.nextCursor).toBeNull();
      const none = await call(owner, 'cuentas_por_cobrar', {
        cursor: Buffer.from(JSON.stringify({ o: false, d: null, n: 'Zzz', i: 'zzz' })).toString('base64url'),
      });
      expect(none.data.rows).toEqual([]);
      expect(none.text).toContain('No hay más clientes con saldo');
      expect(none.text).not.toContain('undefined');
    });
  });
});
