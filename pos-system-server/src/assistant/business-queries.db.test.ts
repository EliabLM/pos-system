import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { createApp } from '../app.js';
import { connectAssistant, fakeMetadataTransport, listenFirst } from '../test/assistant.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

/** A day of Colombia (UTC-5 all year), `days` from today. */
const dayFromToday = (days = 0) =>
  new Date(Date.now() - 5 * 60 * 60 * 1000 + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * The business numbers through the assistant (#364): sales summary, stock alerts
 * and pending purchases, with the official MCP client, for an OWNER and an ADMIN
 * in two organizations. Totals are worked out by hand from the seeded data and
 * compared with what `/api/v1` answers for the same data.
 *
 * Alpha, today (Arroz $2.500, Aceite $10.000):
 * - centro: Ana sells 2 Arroz in cash ($5.000);
 * - centro: Beto sells 1 Aceite in cash ($10.000);
 * - centro: Beto sells 2 Arroz on credit ($5.000), $1.000 paid in cash;
 * - norte: Ana sells 6 Arroz by transfer ($15.000);
 * - centro: one more sale of 2 Arroz, cancelled.
 * And on 3 March 2026, centro: Ana sold 1 Aceite ($10.000).
 *
 * That leaves 8 Arroz (minimum 30) and 1 Aceite (minimum 20); Gorra has none
 * (minimum 5) and never sold.
 *
 * Purchases of alpha: two pending (Sol: 10 Arroz and 5 Aceite, $40.000; then
 * La Palma: 2 Aceite, $12.000), one received and one cancelled.
 */
describe('asistente por MCP: números del negocio (#364)', { timeout: 30_000 }, () => {
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let server: ReturnType<typeof createApp>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  let northStore: { id: string; name: string };
  const clients = new Map<string, Client>();

  /** The assistant of a person, connected once with Consultar: reading needs no more. */
  const assistantOf = async (member: Member): Promise<Client> => {
    const cached = clients.get(member.email);
    if (cached) return cached;
    const { client } = await connectAssistant(api.url, { email: member.email, operate: false });
    if (!client) throw new Error('sin cliente');
    clients.set(member.email, client);
    return client;
  };

  const call = async <Data>(member: Member, name: string, args: Record<string, unknown> = {}) => {
    const client = await assistantOf(member);
    const result = await client.callTool({ name, arguments: args });
    return {
      text: result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n'),
      data: result.structuredContent as unknown as Data,
      isError: result.isError === true,
    };
  };

  /** What `/api/v1` answers to a person. */
  const fromApi = async <Body>(member: Member, path: string): Promise<Body> => {
    const res = await request(server).get(path).set('cookie', await signIn(server, member.email));
    if (res.status !== 200) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body as Body;
  };

  const poster = (cookie: string) => async (path: string, body: object) => {
    const res = await request(server).post(path).set('cookie', cookie).set('idempotency-key', randomUUID()).send(body);
    if (res.status !== 201) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body as { id: string };
  };

  /** A cashier with its open shift in a store. */
  const openCounter = async (tenant: Tenant, cashier: Member, storeId: string, label: string) => {
    const post = poster(await signIn(server, cashier.email));
    const caja = await fixtures.db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId, name: `Caja ${label}` },
    });
    await post('/api/v1/shifts', { cashRegisterId: caja.id, base: 100_000 });
    return post;
  };

  beforeAll(async () => {
    api = await listenFirst();
    server = createApp({ apiUrl: api.url, fetchClientMetadata: fakeMetadataTransport().fetchClientMetadata });
    api.serve(server);
    fixtures = createTenantFixtures(server);
    alpha = await fixtures.createTenant('numeros-alfa');
    beta = await fixtures.createTenant('numeros-beta');
    northStore = await fixtures.db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 2', saleNumberPrefix: 'N' },
      select: { id: true, name: true },
    });
    const northCashier = await fixtures.createUser('numeros-norte');
    await fixtures.db.membership.create({
      data: { userId: northCashier.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: northStore.id },
    });

    const product = (tenant: Tenant, name: string, data: { costPrice: number; salePrice: number; currentStock: number; minStock: number }) =>
      fixtures.db.product.create({ data: { organizationId: tenant.organization.id, name, ...data } });
    const rice = await product(alpha, 'Arroz', { costPrice: 1_000, salePrice: 2_500, currentStock: 20, minStock: 30 });
    const oil = await product(alpha, 'Aceite', { costPrice: 6_000, salePrice: 10_000, currentStock: 3, minStock: 20 });
    await product(alpha, 'Gorra', { costPrice: 5_000, salePrice: 15_000, currentStock: 0, minStock: 5 });
    const betaRice = await product(beta, 'Arroz', { costPrice: 1_000, salePrice: 2_500, currentStock: 100, minStock: 1 });

    const seller = (tenant: Tenant, name: string) =>
      fixtures.db.seller.create({ data: { organizationId: tenant.organization.id, name } });
    const ana = await seller(alpha, 'Ana');
    const beto = await seller(alpha, 'Beto');
    const carla = await seller(beta, 'Carla');
    const method = (tenant: Tenant, name: string, type: 'CASH' | 'TRANSFER') =>
      fixtures.db.paymentMethod.create({ data: { organizationId: tenant.organization.id, name, type } });
    const cash = await method(alpha, 'Efectivo', 'CASH');
    const transfer = await method(alpha, 'Transferencia', 'TRANSFER');
    const betaCash = await method(beta, 'Efectivo', 'CASH');
    const customer = await fixtures.db.customer.create({
      data: { organizationId: alpha.organization.id, firstName: 'Carlos', lastName: 'Gómez' },
    });

    const center = await openCounter(alpha, alpha.admin, alpha.store.id, 'centro');
    const north = await openCounter(alpha, northCashier, northStore.id, 'norte');
    const betaCounter = await openCounter(beta, beta.admin, beta.store.id, 'beta');
    const sale = (
      post: ReturnType<typeof poster>,
      { sellerId, productId, quantity, methodId, amount, saleDate, credit }: {
        sellerId: string;
        productId: string;
        quantity: number;
        methodId: string;
        amount: number;
        saleDate?: string;
        credit?: boolean;
      },
    ) =>
      post('/api/v1/sales', {
        sellerId,
        saleDate,
        ...(credit ? { status: 'CREDIT', customerId: customer.id, dueDate: '2999-01-15' } : { status: 'PAID' }),
        items: [{ productId, quantity }],
        payments: [{ paymentMethodId: methodId, amount }],
      });

    await sale(center, { sellerId: ana.id, productId: oil.id, quantity: 1, methodId: cash.id, amount: 10_000, saleDate: '2026-03-03T10:00:00-05:00' });
    await sale(center, { sellerId: ana.id, productId: rice.id, quantity: 2, methodId: cash.id, amount: 5_000 });
    await sale(center, { sellerId: beto.id, productId: oil.id, quantity: 1, methodId: cash.id, amount: 10_000 });
    await sale(center, { sellerId: beto.id, productId: rice.id, quantity: 2, methodId: cash.id, amount: 1_000, credit: true });
    await sale(north, { sellerId: ana.id, productId: rice.id, quantity: 6, methodId: transfer.id, amount: 15_000 });
    const cancelled = await sale(center, { sellerId: ana.id, productId: rice.id, quantity: 2, methodId: cash.id, amount: 5_000 });
    await fixtures.db.sale.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    await sale(betaCounter, { sellerId: carla.id, productId: betaRice.id, quantity: 2, methodId: betaCash.id, amount: 5_000 });

    const supplier = (tenant: Tenant, name: string) =>
      fixtures.db.supplier.create({ data: { organizationId: tenant.organization.id, name } });
    const sol = await supplier(alpha, 'Distribuidora Sol');
    const palma = await supplier(alpha, 'La Palma');
    const betaSupplier = await supplier(beta, 'Proveedor Beta');
    // Receiving adds stock: it goes to a product that no alert looks at.
    const bag = await product(alpha, 'Bolsa', { costPrice: 50, salePrice: 100, currentStock: 500, minStock: 0 });
    const buyer = async (owner: Member) => {
      const cookie = await signIn(server, owner.email);
      const post = poster(cookie);
      return {
        buy: (supplierId: string, items: { productId: string; quantity: number; unitCost: number }[]) =>
          post('/api/v1/purchases', { supplierId, items }),
        resolve: async (id: string, action: 'receive' | 'cancel', body: object = {}) => {
          const res = await request(server)
            .post(`/api/v1/purchases/${id}/${action}`)
            .set('cookie', cookie)
            .set('idempotency-key', randomUUID())
            .send(body);
          if (res.status !== 200) throw new Error(`${action} ${res.status}: ${res.text}`);
        },
      };
    };
    const alphaBuyer = await buyer(alpha.owner);
    await alphaBuyer.buy(sol.id, [
      { productId: rice.id, quantity: 10, unitCost: 1_000 },
      { productId: oil.id, quantity: 5, unitCost: 6_000 },
    ]);
    await alphaBuyer.buy(palma.id, [{ productId: oil.id, quantity: 2, unitCost: 6_000 }]);
    const received = await alphaBuyer.buy(sol.id, [{ productId: bag.id, quantity: 100, unitCost: 50 }]);
    await alphaBuyer.resolve(received.id, 'receive');
    const dropped = await alphaBuyer.buy(palma.id, [{ productId: bag.id, quantity: 1, unitCost: 50 }]);
    await alphaBuyer.resolve(dropped.id, 'cancel', { reason: 'Pedido repetido' });
    await (await buyer(beta.owner)).buy(betaSupplier.id, [{ productId: betaRice.id, quantity: 3, unitCost: 900 }]);
  }, 90_000);

  afterAll(async () => {
    await Promise.all([...clients.values()].map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  describe('resumen_ventas', () => {
    interface Summary {
      from: string;
      to: string;
      store: string | null;
      total: number;
      salesCount: number;
      averageTicket: number;
      itemsSold: number;
      profit: number;
      groupBy: string;
      groups: { name: string; amount: number; units?: number; salesCount?: number; paymentsCount?: number; profit?: number }[];
      groupCount: number;
      collected?: number;
    }
    const summary = (member: Member, args: Record<string, unknown> = {}) => call<Summary>(member, 'resumen_ventas', args);
    const today = () => ({ from: dayFromToday(), to: dayFromToday() });

    it('el propietario recibe los totales del periodo y lo vendido por producto, como en los reportes de la API', async () => {
      const { data, text } = await summary(alpha.owner, { ...today(), groupBy: 'product' });

      expect(data).toMatchObject({
        ...today(),
        store: null,
        total: 35_000,
        salesCount: 4,
        averageTicket: 8_750,
        itemsSold: 11,
        profit: 19_000,
        groupBy: 'product',
        groupCount: 2,
      });
      expect(data.groups).toEqual([
        { name: 'Arroz', amount: 25_000, units: 10, profit: 15_000 },
        { name: 'Aceite', amount: 10_000, units: 1, profit: 4_000 },
      ]);
      expect(text).toContain('Vendiste $35.000 en 4 ventas');
      expect(text).toContain('Arroz: $25.000 (10 unidades)');
      expect(text).toContain('Aceite: $10.000 (1 unidad)');

      const range = `from=${dayFromToday()}&to=${dayFromToday()}`;
      const detailed = await fromApi<{ summary: { totalRevenue: number; totalSales: number; averageTicket: number; totalProfit: number } }>(
        alpha.owner,
        `/api/v1/reports/sales/detailed?${range}`,
      );
      expect(detailed.summary).toMatchObject({
        totalRevenue: data.total,
        totalSales: data.salesCount,
        averageTicket: data.averageTicket,
        totalProfit: data.profit,
      });
      const byProduct = await fromApi<{ data: { productName: string; revenue: number; quantity: number; profit: number }[] }>(
        alpha.owner,
        `/api/v1/reports/sales/by-product?${range}`,
      );
      expect(byProduct.data.map((row) => [row.productName, row.revenue, row.quantity, row.profit])).toEqual(
        data.groups.map((row) => [row.name, row.amount, row.units, row.profit]),
      );
    });

    it('agrupa por vendedor, igual que el reporte por vendedor', async () => {
      const { data, text } = await summary(alpha.owner, { ...today(), groupBy: 'seller' });

      expect(data).toMatchObject({ total: 35_000, salesCount: 4, groupBy: 'seller' });
      expect(data.groups).toEqual([
        { name: 'Ana', amount: 20_000, salesCount: 2, units: 8 },
        { name: 'Beto', amount: 15_000, salesCount: 2, units: 3 },
      ]);
      expect(text).toContain('Ana: $20.000 (2 ventas)');

      const report = await fromApi<{ data: { sellerName: string; totalRevenue: number; salesCount: number }[] }>(
        alpha.owner,
        `/api/v1/reports/sales/by-seller?from=${dayFromToday()}&to=${dayFromToday()}`,
      );
      expect(report.data.map((row) => [row.sellerName, row.totalRevenue, row.salesCount])).toEqual(
        data.groups.map((row) => [row.name, row.amount, row.salesCount]),
      );
    });

    it('agrupa por medio de pago lo cobrado, que no incluye lo que se debe', async () => {
      const { data, text } = await summary(alpha.owner, { ...today(), groupBy: 'payment_method' });

      expect(data).toMatchObject({ total: 35_000, groupBy: 'payment_method', collected: 31_000 });
      expect(data.groups).toEqual([
        { name: 'Efectivo', amount: 16_000, paymentsCount: 3 },
        { name: 'Transferencia', amount: 15_000, paymentsCount: 1 },
      ]);
      expect(text).toContain('Cobrado por medio de pago: $31.000');
      expect(text).toContain('Efectivo: $16.000 (3 pagos)');

      const report = await fromApi<{ data: { paymentMethodName: string; totalAmount: number; transactionCount: number }[] }>(
        alpha.owner,
        `/api/v1/reports/sales/by-payment-method?from=${dayFromToday()}&to=${dayFromToday()}`,
      );
      expect(report.data.map((row) => [row.paymentMethodName, row.totalAmount, row.transactionCount])).toEqual(
        data.groups.map((row) => [row.name, row.amount, row.paymentsCount]),
      );
    });

    it('toma el periodo que le piden; sin fechas, este mes hasta hoy', async () => {
      const march = await summary(alpha.owner, { from: '2026-03-01', to: '2026-03-31' });
      expect(march.data).toMatchObject({ from: '2026-03-01', to: '2026-03-31', total: 10_000, salesCount: 1 });
      expect(march.data.groups.map((row) => row.name)).toEqual(['Aceite']);
      // The separators of the date depend on the ICU of Node.
      expect(march.text).toMatch(/^Del 1 .*mar.* 2026 al 31 .*mar.* 2026\./);

      const month = await summary(alpha.owner);
      expect(month.data).toMatchObject({
        from: `${dayFromToday().slice(0, 7)}-01`,
        to: dayFromToday(),
        total: 35_000,
        groupBy: 'product',
      });
    });

    it('un periodo sin ventas lo dice', async () => {
      const { data, text } = await summary(alpha.owner, { from: '2026-01-01', to: '2026-01-31' });

      expect(data).toMatchObject({ total: 0, salesCount: 0, groups: [], groupCount: 0 });
      expect(text).toContain('No hubo ventas');
    });

    it('un periodo al revés o de más de un año se explica', async () => {
      expect(await summary(alpha.owner, { from: '2026-03-31', to: '2026-03-01' })).toMatchObject({
        isError: true,
        text: 'La fecha inicial no puede ser posterior a la final',
      });
      const long = await summary(alpha.owner, { from: '2024-01-01', to: '2026-03-01' });
      expect(long.isError).toBe(true);
      expect(long.text).toContain('366 días');
    });

    it('rechaza una fecha mal escrita, que no existe o fuera de los años que se leen', async () => {
      for (const field of ['from', 'to']) {
        for (const [day, reason] of [
          ['03/03/2026', 'Usa el formato AAAA-MM-DD'],
          ['2026-02-30', 'Usa el formato AAAA-MM-DD'],
          ['1999-12-31', 'Usa una fecha entre 2000 y 2100'],
          ['2101-01-01', 'Usa una fecha entre 2000 y 2100'],
        ] as const) {
          const answer = await summary(alpha.owner, { [field]: day });
          expect(answer.isError, `${field}=${day}`).toBe(true);
          expect(answer.text, `${field}=${day}`).toContain(reason);
          expect(answer.text, `${field}=${day}`).not.toContain('$');
        }
      }
    });

    it('rechaza un `limit` que no sea un entero de 1 a 50', async () => {
      for (const limit of [0, 51, 1.5]) {
        const answer = await summary(alpha.owner, { ...today(), limit });
        expect(answer.isError, `limit=${limit}`).toBe(true);
        expect(answer.text, `limit=${limit}`).toContain('limit');
        expect(answer.text, `limit=${limit}`).not.toContain('$');
      }
      expect((await summary(alpha.owner, { ...today(), limit: 50 })).isError).toBe(false);
    });

    it('el propietario puede pedir una sola tienda por su nombre', async () => {
      const { data, text } = await summary(alpha.owner, { ...today(), store: 'norte' });

      expect(data).toMatchObject({ store: northStore.name, total: 15_000, salesCount: 1 });
      expect(text).toContain(`en ${northStore.name}`);
    });

    it('muestra las primeras filas y dice cuántas quedan', async () => {
      const { data, text } = await summary(alpha.owner, { ...today(), limit: 1 });

      expect(data.groups.map((row) => row.name)).toEqual(['Arroz']);
      expect(data.groupCount).toBe(2);
      expect(text).toContain('Hay 1 más');
    });

    it('al administrador le dice que es solo del propietario, sin cifras', async () => {
      for (const member of [alpha.admin, beta.admin]) {
        const answer = await summary(member, today());
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('solo para el propietario');
        expect(answer.text).not.toContain('$');
      }
    });

    it('el propietario de otra organización solo ve lo suyo', async () => {
      const { data } = await summary(beta.owner, { ...today(), groupBy: 'seller' });

      expect(data).toMatchObject({ total: 5_000, salesCount: 1 });
      expect(data.groups.map((row) => row.name)).toEqual(['Carla']);
      expect((await summary(beta.owner, { store: 'norte' })).isError).toBe(true);
    });
  });

  describe('alertas_stock', () => {
    interface Alerts {
      store: string | null;
      alerts: {
        productId: string;
        name: string;
        stock: number;
        minStock: number;
        severity: string;
        dailySales: number;
        daysUntilStockout: number | null;
      }[];
      alertCount: number;
    }
    const alerts = (member: Member, args: Record<string, unknown> = {}) => call<Alerts>(member, 'alertas_stock', args);
    const brief = ({ data }: { data: Alerts }) =>
      data.alerts.map(({ name, stock, severity, daysUntilStockout }) => [name, stock, severity, daysUntilStockout]);
    const apiBrief = async (member: Member, query = '') =>
      (
        await fromApi<{ data: { productName: string; currentStock: number; severity: string; daysUntilStockout: number | null }[] }>(
          member,
          `/api/v1/dashboard/stock-alerts${query}`,
        )
      ).data.map((row) => [row.productName, row.currentStock, row.severity, row.daysUntilStockout]);

    it('el propietario recibe las alertas, las más urgentes primero, como en el dashboard de la API', async () => {
      const answer = await alerts(alpha.owner);

      expect(answer.data).toMatchObject({ store: null, alertCount: 3 });
      expect(brief(answer)).toEqual([
        ['Gorra', 0, 'critical', null],
        ['Aceite', 1, 'critical', 30],
        ['Arroz', 8, 'warning', 24],
      ]);
      expect(answer.data.alerts[2]).toEqual({
        productId: expect.any(String),
        name: 'Arroz',
        sku: null,
        stock: 8,
        minStock: 30,
        severity: 'warning',
        dailySales: 0.33,
        daysUntilStockout: 24,
      });
      expect(answer.text).toContain('Gorra (crítico): agotado, mínimo 5. Sin ventas en los últimos 30 días.');
      expect(answer.text).toContain('Aceite (crítico): queda 1, mínimo 20. Se agota en unos 30 días.');
      expect(answer.text).toContain('Arroz (advertencia): quedan 8, mínimo 30. Se agota en unos 24 días.');
      expect(brief(answer)).toEqual(await apiBrief(alpha.owner));
    });

    it('el administrador recibe los días calculados solo con las ventas de su tienda', async () => {
      const answer = await alerts(alpha.admin);

      expect(answer.data.store).toBe(alpha.store.name);
      // Centro sells 4 Arroz a month, not the 10 of both stores.
      expect(brief(answer)).toEqual([
        ['Gorra', 0, 'critical', null],
        ['Aceite', 1, 'critical', 30],
        ['Arroz', 8, 'warning', 60],
      ]);
      expect(answer.text).toContain(alpha.store.name);
      expect(brief(answer)).toEqual(await apiBrief(alpha.admin));
    });

    it('el propietario puede elegir una tienda; el administrador no puede pedir otra', async () => {
      const north = await alerts(alpha.owner, { store: 'norte' });
      expect(north.data.store).toBe(northStore.name);
      expect(brief(north)).toEqual(await apiBrief(alpha.owner, `?storeId=${northStore.id}`));
      expect(north.data.alerts.find((row) => row.name === 'Arroz')?.daysUntilStockout).toBe(40);

      const refused = await alerts(alpha.admin, { store: 'norte' });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('tu tienda asignada');
    });

    it('muestra las más urgentes y dice cuántas quedan', async () => {
      const { data, text } = await alerts(alpha.owner, { limit: 1 });

      expect(data.alerts.map((row) => row.name)).toEqual(['Gorra']);
      expect(data.alertCount).toBe(3);
      expect(text).toContain('Hay 2 más');
    });

    it('rechaza un `limit` que no sea un entero de 1 a 50', async () => {
      for (const limit of [0, 51, 1.5]) {
        const answer = await alerts(alpha.owner, { limit });
        expect(answer.isError, `limit=${limit}`).toBe(true);
        expect(answer.text, `limit=${limit}`).toContain('limit');
        expect(answer.text, `limit=${limit}`).not.toContain('Gorra');
      }
      expect((await alerts(alpha.owner, { limit: 50 })).isError).toBe(false);
    });

    it('la otra organización no ve las alertas ajenas, ni su propietario ni su administrador', async () => {
      for (const member of [beta.owner, beta.admin]) {
        const { data, text } = await alerts(member);
        expect(data).toMatchObject({ alerts: [], alertCount: 0 });
        expect(text).toContain('Ningún producto');
      }
    });
  });

  describe('compras_pendientes', () => {
    interface Pending {
      purchases: {
        id: string;
        purchaseNumber: string;
        date: string;
        supplier: string;
        total: number;
        items: { product: string; quantity: number; unitCost: number; subtotal: number }[];
      }[];
      nextCursor: string | null;
    }
    const pending = (member: Member, args: Record<string, unknown> = {}) =>
      call<Pending>(member, 'compras_pendientes', args);

    it('el propietario ve las compras por recibir con proveedor, productos y total, como en la API', async () => {
      const { data, text } = await pending(alpha.owner);

      expect(data.nextCursor).toBeNull();
      expect(data.purchases.map(({ supplier, total }) => [supplier, total])).toEqual([
        ['La Palma', 12_000],
        ['Distribuidora Sol', 40_000],
      ]);
      expect(data.purchases[1]?.items).toEqual([
        { product: 'Arroz', quantity: 10, unitCost: 1_000, subtotal: 10_000 },
        { product: 'Aceite', quantity: 5, unitCost: 6_000, subtotal: 30_000 },
      ]);
      expect(data.purchases[0]?.date).toContain(`${dayFromToday()}T`);
      expect(data.purchases[0]?.date).toContain('-05:00');
      expect(text).toContain('Distribuidora Sol: $40.000');
      expect(text).toContain('10 × Arroz, 5 × Aceite');
      expect(text).toContain(data.purchases[0]?.purchaseNumber);

      const listed = await fromApi<{ data: { id: string; total: number; supplier: { name: string } }[] }>(
        alpha.owner,
        '/api/v1/purchases?status=PENDING',
      );
      expect(listed.data.map((row) => [row.id, row.supplier.name, row.total])).toEqual(
        data.purchases.map((row) => [row.id, row.supplier, row.total]),
      );
    });

    it('entrega de a pocas y sigue con el cursor; nunca más de 20', async () => {
      const first = await pending(alpha.owner, { limit: 1 });
      expect(first.data.purchases.map((row) => row.supplier)).toEqual(['La Palma']);
      expect(first.text).toContain('Hay más');

      const second = await pending(alpha.owner, { limit: 1, cursor: first.data.nextCursor });
      expect(second.data.purchases.map((row) => row.supplier)).toEqual(['Distribuidora Sol']);
      expect(second.data.nextCursor).toBeNull();
      expect((await pending(alpha.owner, { limit: 21 })).isError).toBe(true);
    });

    it('al administrador le dice que es solo del propietario, sin cifras', async () => {
      for (const member of [alpha.admin, beta.admin]) {
        const answer = await pending(member);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('solo para el propietario');
        expect(answer.text).not.toContain('$');
      }
    });

    it('la otra organización solo ve las suyas; sin pendientes, lo dice', async () => {
      const own = await pending(beta.owner);
      expect(own.data.purchases.map(({ supplier, total }) => [supplier, total])).toEqual([['Proveedor Beta', 2_700]]);

      await fixtures.db.purchase.updateMany({
        where: { organizationId: beta.organization.id },
        data: { status: 'CANCELLED' },
      });
      const none = await pending(beta.owner);
      expect(none.data.purchases).toEqual([]);
      expect(none.text).toBe('No tienes compras pendientes por recibir.');
    });
  });

  it('las tres herramientas están en Consultar y se anuncian como de solo lectura', async () => {
    // `assistantOf` connects with Consultar only, for the owner and the admin alike.
    const { tools } = await (await assistantOf(alpha.owner)).listTools();
    for (const name of ['resumen_ventas', 'alertas_stock', 'compras_pendientes']) {
      expect(tools.find((tool) => tool.name === name)?.annotations, name).toMatchObject({ readOnlyHint: true });
    }
  });
});
