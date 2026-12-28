import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { createApp } from '../app.js';
import { connectAssistant, cursorIn, fakeMetadataTransport, idIn, listenFirst } from '../test/assistant.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const today = () => new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

describe('asistente por MCP: herramientas de consulta (#333)', { timeout: 30_000 }, () => {
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let server: ReturnType<typeof createApp>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  const clients = new Map<string, Client>();
  let northStore: { id: string; name: string };
  let carlos: string;
  let foreignCustomer: string;
  const sales = {} as Record<'cash' | 'credit' | 'overdue' | 'cancelled' | 'northCredit' | 'northTransfer', string>;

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

  const counter = async (tenant: Tenant, cashier: Member, storeId: string, label: string, type: 'CASH' | 'TRANSFER') => {
    const organizationId = tenant.organization.id;
    const cookie = await signIn(server, cashier.email);
    const caja = await fixtures.db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const post = async (path: string, body: object) => {
      const res = await request(server).post(path).set('cookie', cookie).set('idempotency-key', randomUUID()).send(body);
      if (res.status !== 201) throw new Error(`${path} ${res.status}: ${res.text}`);
      return res.body as { id: string; saleNumber: string };
    };
    await post('/api/v1/shifts', { cashRegisterId: caja.id, base: 100_000 });
    const item = await fixtures.db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 2_500, currentStock: 1_000 },
    });
    const seller = await fixtures.db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const method = await fixtures.db.paymentMethod.create({
      data: { organizationId, name: type === 'CASH' ? `Efectivo ${label}` : `Transferencia ${label}`, type },
    });
    return ({ customerId, dueDate, paid, saleDate }: { customerId?: string; dueDate?: string; paid?: number; saleDate?: string } = {}) => {
      const amount = paid ?? (dueDate ? 0 : 5_000);
      return post('/api/v1/sales', {
        sellerId: seller.id,
        customerId,
        status: dueDate ? 'CREDIT' : 'PAID',
        dueDate,
        saleDate,
        items: [{ productId: item.id, quantity: 2 }],
        payments: amount > 0 ? [{ paymentMethodId: method.id, amount }] : [],
      });
    };
  };

  const createCustomer = async (tenant: Tenant, firstName: string, lastName: string, data: Record<string, unknown> = {}) =>
    (await fixtures.db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, ...data } })).id;

  beforeAll(async () => {
    api = await listenFirst();
    server = createApp({ apiUrl: api.url, fetchClientMetadata: fakeMetadataTransport().fetchClientMetadata });
    api.serve(server);
    fixtures = createTenantFixtures(server);
    alpha = await fixtures.createTenant('consultas-alfa');
    beta = await fixtures.createTenant('consultas-beta');
    const product = (tenant: Tenant, name: string, data: Record<string, unknown> = {}) => ({
      organizationId: tenant.organization.id,
      name,
      costPrice: 80_000,
      salePrice: 120_000,
      currentStock: 10,
      minStock: 2,
      ...data,
    });
    await fixtures.db.product.createMany({
      data: [
        product(alpha, 'Tenis Nike Zoom', { sku: 'NZ-01', barcode: '7700000000011' }),
        product(alpha, 'Tenis Nike Air', { currentStock: 2 }),
        product(alpha, 'Tenis Nike retirado', { isActive: false }),
        product(alpha, 'Gorra', { currentStock: 0, minStock: 0 }),
        product(beta, 'Tenis Nike Zoom', { salePrice: 999_000 }),
      ],
    });
    carlos = await createCustomer(alpha, 'Carlos', 'Gómez', {
      document: '1020304050',
      documentType: 'CC',
      phone: '3001234567',
    });
    await createCustomer(alpha, 'Carla', 'Ruiz');
    await createCustomer(alpha, 'Carmen', 'Retirada', { isActive: false });
    foreignCustomer = await createCustomer(beta, 'Carlos', 'Beta');

    northStore = await fixtures.db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 2', saleNumberPrefix: 'N' },
      select: { id: true, name: true },
    });
    const northCashier = await fixtures.createUser('consultas-norte');
    await fixtures.db.membership.create({
      data: { userId: northCashier.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: northStore.id },
    });
    const sell = await counter(alpha, alpha.admin, alpha.store.id, 'centro', 'CASH');
    const sellNorth = await counter(alpha, northCashier, northStore.id, 'norte', 'TRANSFER');
    const sellBeta = await counter(beta, beta.admin, beta.store.id, 'beta', 'CASH');

    sales.overdue = (await sell({ customerId: carlos, dueDate: '2026-04-01', saleDate: '2026-03-03T10:00:00-05:00' })).saleNumber;
    sales.cash = (await sell()).saleNumber;
    sales.credit = (await sell({ customerId: carlos, dueDate: '2999-01-15', paid: 1_000 })).saleNumber;
    const cancelled = await sell();
    sales.cancelled = cancelled.saleNumber;
    await fixtures.db.sale.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    sales.northCredit = (await sellNorth({ customerId: carlos, dueDate: '2999-02-01' })).saleNumber;
    sales.northTransfer = (await sellNorth()).saleNumber;
    await sellBeta();
  }, 90_000);

  afterAll(async () => {
    await Promise.all([...clients.values()].map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  it('las cinco herramientas se anuncian como de solo lectura', async () => {
    const { tools } = await (await assistantOf(alpha.owner)).listTools();
    for (const name of [
      'buscar_productos',
      'productos_por_agotarse',
      'buscar_clientes',
      'detalle_cliente',
      'ventas_de_hoy',
    ]) {
      expect(tools.find((tool) => tool.name === name)?.annotations, name).toMatchObject({ readOnlyHint: true });
    }
  });

  describe('buscar_productos', () => {
    interface Products {
      products: { id: string; name: string; price: number; stock: number; cost?: number }[];
      nextCursor: string | null;
    }
    const search = (member: Member, args: Record<string, unknown>) => call<Products>(member, 'buscar_productos', args);

    it('el propietario busca por nombre y recibe precio, stock y costo, solo de su organización', async () => {
      const { data, text } = await search(alpha.owner, { search: 'nike' });

      expect(data.products.map((product) => product.name)).toEqual(['Tenis Nike Air', 'Tenis Nike Zoom']);
      expect(data.products[1]).toEqual({
        id: expect.any(String),
        name: 'Tenis Nike Zoom',
        sku: 'NZ-01',
        barcode: '7700000000011',
        price: 120_000,
        cost: 80_000,
        stock: 10,
        minStock: 2,
      });
      expect(data.nextCursor).toBeNull();
      expect(text).toContain('Tenis Nike Zoom');
      expect(text).toContain('$120.000');
      expect(text).toContain('Costo: $80.000');
    });

    it('el administrador nunca recibe el costo', async () => {
      const { data, text } = await search(alpha.admin, { search: 'NZ-01' });

      expect(data.products).toHaveLength(1);
      expect(data.products[0]).not.toHaveProperty('cost');
      expect(text).not.toContain('Costo');
      expect(text).not.toContain('80.000');
    });

    it('busca por código de barras y la otra organización solo ve lo suyo', async () => {
      expect((await search(alpha.admin, { search: '7700000000011' })).data.products).toHaveLength(1);
      expect((await search(beta.owner, { search: 'nike' })).data.products.map((product) => product.price)).toEqual([
        999_000,
      ]);
      expect((await search(beta.owner, { search: 'gorra' })).text).toContain('No encontré productos');
    });

    it('entrega de a pocos y sigue con el cursor; nunca más de 20', async () => {
      const first = await search(alpha.owner, { search: 'nike', limit: 1 });
      expect(first.data.products.map((product) => product.name)).toEqual(['Tenis Nike Air']);
      expect(first.text).toContain('Hay más');

      const second = await search(alpha.owner, { search: 'nike', limit: 1, cursor: first.data.nextCursor });
      expect(second.data.products.map((product) => product.name)).toEqual(['Tenis Nike Zoom']);
      expect(second.data.nextCursor).toBeNull();

      const read = await search(alpha.owner, { search: 'nike', limit: 1, cursor: cursorIn(first.text) });
      expect(read.text).toContain('Tenis Nike Zoom');

      expect((await search(alpha.owner, { search: 'nike', limit: 21 })).isError).toBe(true);
      const broken = await search(alpha.owner, { search: 'nike', cursor: 'no-es-un-cursor' });
      expect(broken).toMatchObject({ isError: true, text: 'El cursor no es válido' });
    });
  });

  describe('productos_por_agotarse', () => {
    interface LowStock {
      products: { id: string; name: string; stock: number; minStock: number; outOfStock: boolean; cost?: number }[];
      nextCursor: string | null;
    }

    it('trae los que están en el mínimo o por debajo y marca los agotados', async () => {
      const { data, text } = await call<LowStock>(alpha.owner, 'productos_por_agotarse');

      expect(data.products.map(({ name, stock, outOfStock }) => ({ name, stock, outOfStock }))).toEqual([
        { name: 'Gorra', stock: 0, outOfStock: true },
        { name: 'Tenis Nike Air', stock: 2, outOfStock: false },
      ]);
      expect(text).toContain('Gorra: agotado');
      expect(text).toContain('Tenis Nike Air: quedan 2 (mínimo 2)');
    });

    it('el texto basta para pedir la página siguiente', async () => {
      const first = await call<LowStock>(alpha.owner, 'productos_por_agotarse', { limit: 1 });
      const second = await call<LowStock>(alpha.owner, 'productos_por_agotarse', { limit: 1, cursor: cursorIn(first.text) });

      expect(second.text).toContain('Tenis Nike Air');
      expect(idIn(second.text, 'Tenis Nike Air')).toBe(second.data.products[0]?.id);
    });

    it('el administrador no recibe el costo y la otra organización no ve nada', async () => {
      const admin = await call<LowStock>(alpha.admin, 'productos_por_agotarse', { limit: 1 });
      expect(admin.data.products).toHaveLength(1);
      expect(admin.data.products[0]).not.toHaveProperty('cost');
      expect(admin.data.nextCursor).toEqual(expect.any(String));

      const other = await call<LowStock>(beta.admin, 'productos_por_agotarse');
      expect(other.data.products).toEqual([]);
      expect(other.text).toContain('Ningún producto');
    });
  });

  describe('buscar_clientes', () => {
    interface Customers {
      customers: { id: string; name: string; document: string | null; phone: string | null }[];
      nextCursor: string | null;
    }
    const search = (member: Member, args: Record<string, unknown>) => call<Customers>(member, 'buscar_clientes', args);

    it('busca por nombre, documento o teléfono, solo los activos de su organización', async () => {
      const byName = await search(alpha.admin, { search: 'car' });
      expect(byName.data.customers.map((found) => found.name)).toEqual(['Carla Ruiz', 'Carlos Gómez']);

      const expected = {
        id: carlos,
        name: 'Carlos Gómez',
        documentType: 'CC',
        document: '1020304050',
        phone: '3001234567',
        email: null,
      };
      expect((await search(alpha.owner, { search: '1020304050' })).data.customers).toEqual([expected]);
      const byPhone = await search(alpha.owner, { search: '3001234567' });
      expect(byPhone.data.customers).toEqual([expected]);
      expect(byPhone.text).toContain('Carlos Gómez');
      expect(byPhone.text).toContain('CC 1020304050');

      expect((await search(beta.owner, { search: 'car' })).data.customers.map((found) => found.name)).toEqual([
        'Carlos Beta',
      ]);
      expect((await search(beta.admin, { search: 'ruiz' })).text).toContain('No encontré clientes');
    });

    it('entrega de a pocos; nunca más de 20', async () => {
      const first = await search(alpha.owner, { search: 'car', limit: 1 });
      expect(first.data.customers).toHaveLength(1);
      const second = await search(alpha.owner, { search: 'car', limit: 1, cursor: first.data.nextCursor });
      expect(second.data.customers.map((found) => found.name)).toEqual(['Carlos Gómez']);
      expect((await search(alpha.owner, { search: 'car', limit: 21 })).isError).toBe(true);
    });
  });

  describe('siguiendo los pasos solo con el texto', () => {
    it('de la búsqueda, con su página siguiente, al saldo del cliente', async () => {
      const first = await call<unknown>(alpha.owner, 'buscar_clientes', { search: 'car', limit: 1 });
      const second = await call<unknown>(alpha.owner, 'buscar_clientes', {
        search: 'car',
        limit: 1,
        cursor: cursorIn(first.text),
      });
      const detail = await call<unknown>(alpha.owner, 'detalle_cliente', {
        customerId: idIn(second.text, 'Carlos Gómez'),
      });

      expect(detail.text).toContain('Saldo por cobrar: $14.000');
    });
  });

  describe('detalle_cliente', () => {
    interface Detail {
      customer: { id: string; name: string };
      balance: number;
      overdueBalance: number;
      creditSalesCount: number;
      creditSales: { saleNumber: string; store: string; dueDate: string | null; total: number; balance: number; overdue: boolean }[];
      payments: { amount: number; method: string; saleNumber: string; date: string }[];
    }
    const detail = (member: Member, customerId: string) => call<Detail>(member, 'detalle_cliente', { customerId });

    it('el propietario ve lo que debe en todas las tiendas, con las vencidas marcadas y sus abonos', async () => {
      const { data, text } = await detail(alpha.owner, carlos);

      expect(data.customer).toMatchObject({ id: carlos, name: 'Carlos Gómez' });
      expect(data).toMatchObject({ balance: 14_000, overdueBalance: 5_000, creditSalesCount: 3 });
      expect(data.creditSales.map(({ saleNumber, balance, overdue, dueDate }) => ({ saleNumber, balance, overdue, dueDate }))).toEqual([
        { saleNumber: sales.overdue, balance: 5_000, overdue: true, dueDate: '2026-04-01' },
        { saleNumber: sales.credit, balance: 4_000, overdue: false, dueDate: '2999-01-15' },
        { saleNumber: sales.northCredit, balance: 5_000, overdue: false, dueDate: '2999-02-01' },
      ]);
      expect(data.payments).toEqual([
        {
          amount: 1_000,
          method: 'Efectivo centro',
          kind: 'SALE',
          saleNumber: sales.credit,
          store: expect.any(String),
          reference: null,
          date: expect.stringContaining('-05:00'),
        },
      ]);
      expect(text).toContain('Saldo por cobrar: $14.000');
      expect(text).toContain('VENCIDA');
      expect(text).toContain('$1.000');
    });

    it('el administrador solo ve lo de su tienda', async () => {
      const { data } = await detail(alpha.admin, carlos);

      expect(data).toMatchObject({ balance: 9_000, overdueBalance: 5_000, creditSalesCount: 2 });
      expect(data.creditSales.map((sale) => sale.saleNumber)).toEqual([sales.overdue, sales.credit]);
    });

    it('un cliente sin deudas queda en cero', async () => {
      const { data, text } = await detail(beta.owner, foreignCustomer);

      expect(data).toMatchObject({ balance: 0, creditSales: [], payments: [] });
      expect(text).toContain('No debe nada');
    });

    it('no existe el cliente de otra organización, ni para su propietario ni para su administrador', async () => {
      for (const member of [beta.owner, beta.admin]) {
        expect(await detail(member, carlos)).toMatchObject({ isError: true, text: 'No existe ese cliente' });
      }
      expect(await detail(alpha.admin, foreignCustomer)).toMatchObject({ isError: true, text: 'No existe ese cliente' });
    });
  });

  describe('ventas_de_hoy', () => {
    interface Day {
      date: string;
      store: string | null;
      total: number;
      salesCount: number;
      byPaymentMethod: { method: string; amount: number }[];
      onCredit: number;
      sales: { saleNumber: string; status: string; total: number; balance: number; store: string; time: string }[];
      nextCursor: string | null;
    }
    const day = (member: Member, args: Record<string, unknown> = {}) => call<Day>(member, 'ventas_de_hoy', args);

    it('el propietario ve cuánto lleva en todas sus tiendas, por medio de pago, sin las anuladas', async () => {
      const { data, text } = await day(alpha.owner);

      expect(data).toMatchObject({ date: today(), store: null, total: 20_000, salesCount: 4, onCredit: 9_000 });
      expect(data.byPaymentMethod).toEqual([
        { method: 'Efectivo centro', amount: 6_000 },
        { method: 'Transferencia norte', amount: 5_000 },
      ]);
      expect(data.sales.map((sale) => [sale.saleNumber, sale.status])).toEqual([
        [sales.northTransfer, 'PAID'],
        [sales.northCredit, 'CREDIT'],
        [sales.cancelled, 'CANCELLED'],
        [sales.credit, 'CREDIT'],
        [sales.cash, 'PAID'],
      ]);
      expect(data.sales[0]).toMatchObject({ total: 5_000, balance: 0, store: northStore.name });
      expect(data.sales[0]?.time).toContain(`${today()}T`);
      expect(text).toContain('Hoy llevas $20.000 en 4 ventas');
      expect(text).toContain('Efectivo centro: $6.000');
      expect(text).toContain('A crédito, por cobrar: $9.000');
    });

    it('el administrador solo ve las de su tienda', async () => {
      const { data } = await day(alpha.admin);

      expect(data).toMatchObject({ store: alpha.store.name, total: 10_000, salesCount: 2, onCredit: 4_000 });
      expect(data.byPaymentMethod).toEqual([{ method: 'Efectivo centro', amount: 6_000 }]);
      expect(data.sales.map((sale) => sale.saleNumber)).toEqual([sales.cancelled, sales.credit, sales.cash]);
    });

    it('el propietario puede elegir una tienda por su nombre', async () => {
      const { data } = await day(alpha.owner, { store: 'norte' });

      expect(data).toMatchObject({ store: northStore.name, total: 10_000, salesCount: 2, onCredit: 5_000 });
      expect(data.byPaymentMethod).toEqual([{ method: 'Transferencia norte', amount: 5_000 }]);
    });

    it('un nombre que no es de una sola tienda se explica con las que hay', async () => {
      for (const store of ['sur', 'tienda']) {
        const answer = await day(alpha.owner, { store });
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain(alpha.store.name);
        expect(answer.text).toContain(northStore.name);
      }
      const foreign = await day(beta.owner, { store: 'norte' });
      expect(foreign.isError).toBe(true);
      expect(foreign.text).not.toContain(northStore.name);
    });

    it('el administrador no puede pedir otra tienda, pero sí nombrar la suya', async () => {
      expect(await day(alpha.admin, { store: 'norte' })).toMatchObject({
        isError: true,
        text: 'Solo puedes ver las ventas de tu tienda asignada',
      });
      expect((await day(alpha.admin, { store: alpha.store.name })).data.total).toBe(10_000);
    });

    it('cada organización ve solo lo suyo', async () => {
      for (const member of [beta.owner, beta.admin]) {
        expect((await day(member)).data).toMatchObject({ total: 5_000, salesCount: 1, onCredit: 0 });
      }
    });

    it('la lista sale de a pocas y los totales son de todo el día', async () => {
      const first = await day(alpha.owner, { limit: 2 });
      expect(first.data.sales.map((sale) => sale.saleNumber)).toEqual([sales.northTransfer, sales.northCredit]);
      expect(first.data.total).toBe(20_000);

      const second = await day(alpha.owner, { limit: 2, cursor: first.data.nextCursor });
      expect(second.data.sales.map((sale) => sale.saleNumber)).toEqual([sales.cancelled, sales.credit]);
      const read = await day(alpha.owner, { limit: 2, cursor: cursorIn(first.text) });
      expect(read.text).toContain(sales.cancelled);
      expect((await day(alpha.owner, { limit: 51 })).isError).toBe(true);
    });
  });
});
