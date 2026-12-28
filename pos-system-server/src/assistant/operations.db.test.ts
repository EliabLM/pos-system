import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { createApp } from '../app.js';
import { createTenantFixtures, type Member, type Tenant } from '../test/fixtures.js';
import {
  ASSISTANT_CLIENT_ID,
  ASSISTANT_NAME,
  connectAssistant,
  idIn,
  fakeMetadataTransport,
  listenFirst,
  SECOND_ASSISTANT_CLIENT_ID,
} from '../test/assistant.js';
import { createConfirmationKeys } from './confirmation-key.js';

const SECRET = 'test-confirmation-secret-0123456789abcdef';
const ELEVEN_MINUTES = 11 * 60 * 1000;

interface Answer {
  text: string;
  data: Record<string, unknown>;
  isError: boolean;
}

interface Prepared {
  key: string;
  expiresAt: string;
  summary: Record<string, unknown>;
}

interface Shop {
  zoom: { id: string; name: string };
  air: { id: string; name: string };
  rice: { id: string; name: string };
  cash: string;
  transfer: string;
  customer: { id: string; name: string };
}

describe('asistente por MCP: preparar y confirmar (#334)', { timeout: 60_000 }, () => {
  const metadata = fakeMetadataTransport();
  const clock = { offset: 0 };
  const keys = createConfirmationKeys(SECRET, () => Date.now() + clock.offset);
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaShop: Shop;
  let betaShop: Shop;
  const clients: Client[] = [];

  const connect = async (choices: Parameters<typeof connectAssistant>[1]) => {
    const { client } = await connectAssistant(api.url, choices);
    if (!client) throw new Error('sin cliente');
    clients.push(client);
    return client;
  };

  const connections = new Map<string, Client>();
  const as = async (member: Member, { operate = true }: { operate?: boolean } = {}) => {
    const id = `${member.email}:${operate}`;
    const cached = connections.get(id);
    if (cached) return cached;
    const client = await connect({ email: member.email, operate });
    connections.set(id, client);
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

  const prepare = async (client: Client, name: string, args: Record<string, unknown>) => {
    const answer = await call(client, name, args);
    if (answer.isError) throw new Error(`${name}: ${answer.text}`);
    return { ...answer, prepared: answer.data as unknown as Prepared };
  };

  const confirm = (client: Client, key: string) => call(client, 'confirmar', { key });

  const db = () => fixtures.db;

  const shopOf = async (tenant: Tenant): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    const product = (name: string, salePrice: number, currentStock: number, sku: string) =>
      db().product.create({
        data: { organizationId, name, costPrice: 1_000, salePrice, currentStock, sku },
        select: { id: true, name: true },
      });
    const method = async (name: string, type: 'CASH' | 'TRANSFER') =>
      (await db().paymentMethod.create({ data: { organizationId, name, type } })).id;
    for (const member of [tenant.owner, tenant.admin]) {
      const own = await db().seller.findFirst({ where: { organizationId, userId: member.id } });
      if (!own) await db().seller.create({ data: { organizationId, userId: member.id, name: member.name } });
    }
    await db().seller.create({ data: { organizationId, name: 'Vendedora Lucía' } });
    const customer = await db().customer.create({
      data: { organizationId, firstName: 'Carlos', lastName: 'Gómez', document: '1010' },
    });
    await db().cashRegister.createMany({
      data: [
        { organizationId, storeId: tenant.store.id, name: 'Caja 1' },
        { organizationId, storeId: tenant.store.id, name: 'Caja 2' },
      ],
    });
    return {
      zoom: await product('Nike Zoom', 120_000, 10, `ZOOM-${organizationId.slice(0, 6)}`),
      air: await product('Nike Air', 150_000, 5, `AIR-${organizationId.slice(0, 6)}`),
      rice: await product('Arroz', 2_500, 1_000, `ARR-${organizationId.slice(0, 6)}`),
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      customer: { id: customer.id, name: 'Carlos Gómez' },
    };
  };

  const openShiftByAssistant = async (member: Member, cashRegister: string, base = 100_000) => {
    const client = await as(member);
    const { prepared } = await prepare(client, 'preparar_apertura', { cashRegister, base });
    const done = await confirm(client, prepared.key);
    if (done.isError) throw new Error(done.text);
    return done.data.shiftId as string;
  };

  const salesOf = (tenant: Tenant) => db().sale.count({ where: { organizationId: tenant.organization.id } });
  const stockOf = async (productId: string) =>
    (await db().product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;
  const assistantAudit = (tenant: Tenant, event: string) =>
    db().auditLog.findMany({
      where: { organizationId: tenant.organization.id, metadata: { path: ['event'], equals: event } },
      orderBy: { sequence: 'asc' },
    });

  const newMember = async (tenant: Tenant, label: string, role: 'ADMIN' | 'OWNER' = 'ADMIN') => {
    const member = await fixtures.createUser(label);
    await db().membership.create({
      data: {
        userId: member.id,
        organizationId: tenant.organization.id,
        role,
        ...(role === 'ADMIN' ? { defaultStoreId: tenant.store.id } : {}),
      },
    });
    await db().seller.create({ data: { organizationId: tenant.organization.id, userId: member.id, name: member.name } });
    return member;
  };

  beforeAll(async () => {
    api = await listenFirst();
    const app = createApp({ apiUrl: api.url, fetchClientMetadata: metadata.fetchClientMetadata, confirmationKeys: keys });
    api.serve(app);
    fixtures = createTenantFixtures(app);
    alpha = await fixtures.createTenant('mcp-op-alfa');
    beta = await fixtures.createTenant('mcp-op-beta');
    alphaShop = await shopOf(alpha);
    betaShop = await shopOf(beta);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  it('publica las cinco preparar_* como de solo lectura y confirmar como escritura no idempotente ni reversible', async () => {
    const { tools } = await (await as(alpha.owner)).listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    for (const name of ['preparar_venta', 'preparar_abono', 'preparar_apertura', 'preparar_ingreso', 'preparar_retiro']) {
      expect(byName.get(name)?.annotations).toMatchObject({ readOnlyHint: true });
    }
    expect(byName.get('confirmar')?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    });
  });

  describe('sin turno abierto', () => {
    it('vender, abonar e ingresar dicen que no hay turno y sugieren preparar_apertura', async () => {
      const client = await as(alpha.admin);
      for (const [name, args] of [
        ['preparar_venta', { items: [{ product: 'Nike Zoom', quantity: 1 }] }],
        ['preparar_abono', { sale: 'A-000001', amount: 1_000 }],
        ['preparar_ingreso', { amount: 1_000, reason: 'Cambio' }],
        ['preparar_retiro', { amount: 1_000, reason: 'Pago proveedor' }],
      ] as const) {
        const answer = await call(client, name, args);
        expect(answer.isError, name).toBe(true);
        expect(answer.text, name).toContain('No tienes un turno abierto');
        expect(answer.text, name).toContain('preparar_apertura');
      }
    });
  });

  describe('apertura', () => {
    it('muestra el último cierre de la caja como referencia, no abre nada hasta confirmar y no abre dos veces', async () => {
      const caja = await db().cashRegister.findFirstOrThrow({
        where: { organizationId: alpha.organization.id, name: 'Caja 1' },
      });
      await db().cashShift.create({
        data: {
          organizationId: alpha.organization.id,
          cashRegisterId: caja.id,
          openedById: alpha.owner.id,
          base: 50_000,
          status: 'CLOSED',
          countedCash: 80_000,
          expectedCash: 80_000,
          difference: 0,
          closedAt: new Date(),
          closedById: alpha.owner.id,
        },
      });
      const client = await as(alpha.admin);

      const { prepared, text } = await prepare(client, 'preparar_apertura', { cashRegister: 'caja 1', base: 90_000 });
      expect(prepared.summary).toEqual({
        cashRegister: 'Caja 1',
        store: alpha.store.name,
        base: 90_000,
        lastCountedCash: 80_000,
        difference: 10_000,
      });
      expect(text).toContain('$80.000');
      expect(text).toContain('Todavía no se ha registrado nada');
      expect(text).toContain(prepared.key);
      const open = { organizationId: alpha.organization.id, openedById: alpha.admin.id, status: 'OPEN' as const };
      expect(await db().cashShift.count({ where: open })).toBe(0);

      const done = await confirm(client, prepared.key);
      expect(done.isError).toBe(false);
      expect(done.data).toMatchObject({ kind: 'opening', cashRegister: 'Caja 1', base: 90_000 });
      expect(done.text).toContain('Turno abierto en Caja 1');

      const again = await confirm(client, prepared.key);
      expect(again).toEqual(done);
      expect(await db().cashShift.count({ where: open })).toBe(1);

      const [entry, ...others] = await assistantAudit(alpha, 'shift.opened');
      expect(others).toEqual([]);
      expect(await assistantAudit(alpha, 'assistant.shift_opened')).toEqual([]);
      expect(entry).toMatchObject({
        actorUserId: alpha.admin.id,
        action: 'CREATE',
        theme: 'CASH',
        newValues: { base: expect.any(Number), cashRegisterId: expect.any(String) },
        metadata: {
          event: 'shift.opened',
          channel: 'ASSISTANT',
          assistant: { clientId: ASSISTANT_CLIENT_ID, name: ASSISTANT_NAME },
        },
      });
    });

    it('sin decir la caja usa la única libre; con varias libres pregunta cuál', async () => {
      const only = await prepare(await as(alpha.owner), 'preparar_apertura', { base: 10_000 });
      expect(only.prepared.summary).toMatchObject({ cashRegister: 'Caja 2' });

      const answer = await call(await as(beta.owner), 'preparar_apertura', { base: 10_000 });
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('¿En qué caja abro el turno? Cajas libres: Caja 1');
      expect(answer.text).toContain('Caja 2');
    });
  });

  describe('venta', () => {
    beforeAll(async () => {
      await openShiftByAssistant(alpha.owner, 'Caja 2', 200_000);
    });

    it('entre dos productos con el mismo nombre, el texto de la búsqueda basta para vender el que es', async () => {
      const organizationId = alpha.organization.id;
      const shirt = { organizationId, name: 'Camiseta básica', costPrice: 1_000, currentStock: 5 };
      await db().product.create({ data: { ...shirt, salePrice: 30_000 } });
      const wanted = await db().product.create({ data: { ...shirt, salePrice: 45_000 } });
      const client = await as(alpha.owner);

      const found = await call(client, 'buscar_productos', { search: 'camiseta' });
      const { prepared } = await prepare(client, 'preparar_venta', {
        items: [{ product: idIn(found.text, '$45.000'), quantity: 1 }],
      });

      expect(prepared.summary).toMatchObject({ total: 45_000 });
      expect(idIn(found.text, '$45.000')).toBe(wanted.id);
    });

    it('con los valores por defecto: vendedor propio, tienda y caja del turno, efectivo por el total', async () => {
      const client = await as(alpha.admin);
      const before = { sales: await salesOf(alpha), stock: await stockOf(alphaShop.zoom.id) };

      const { prepared, text } = await prepare(client, 'preparar_venta', {
        items: [{ product: 'nike zoom', quantity: 2 }],
        customer: 'Carlos',
      });
      expect(prepared.summary).toMatchObject({
        store: alpha.store.name,
        cashRegister: 'Caja 1',
        seller: alpha.admin.name,
        customer: 'Carlos Gómez',
        credit: false,
        lines: [{ product: 'Nike Zoom', quantity: 2, unitPrice: 120_000, listPrice: 120_000, subtotal: 240_000 }],
        total: 240_000,
        payments: [{ method: 'Efectivo', amount: 240_000 }],
        outcome: 'SALE',
        shortages: [],
      });
      expect(text).toContain('2 × Nike Zoom a $120.000 = $240.000');
      expect(text).toContain('Pago: Efectivo $240.000');
      expect(await salesOf(alpha)).toBe(before.sales);
      expect(await stockOf(alphaShop.zoom.id)).toBe(before.stock);

      const done = await confirm(client, prepared.key);
      expect(done.isError).toBe(false);
      expect(done.data).toMatchObject({ kind: 'sale', total: 240_000, paid: 240_000, balance: 0, store: alpha.store.name });
      expect(done.text).toContain(`Venta ${String(done.data.saleNumber)} registrada`);
      expect(await stockOf(alphaShop.zoom.id)).toBe(before.stock - 2);

      const sale = await db().sale.findFirstOrThrow({
        where: { id: done.data.saleId as string },
        include: { seller: true, salePayments: true },
      });
      expect(sale).toMatchObject({ customerId: alphaShop.customer.id, userId: alpha.admin.id, status: 'PAID' });
      expect(sale.seller.userId).toBe(alpha.admin.id);
      expect(sale.salePayments.map((payment) => payment.paymentMethodId)).toEqual([alphaShop.cash]);

      expect(await assistantAudit(alpha, 'assistant.sale_created')).toEqual([]);
      const audits = (await assistantAudit(alpha, 'sale.created')).filter((row) => row.targetId === sale.id);
      expect(audits).toHaveLength(1);
      expect(audits.at(-1)).toMatchObject({
        actorUserId: alpha.admin.id,
        targetId: sale.id,
        metadata: { channel: 'ASSISTANT', assistant: { name: ASSISTANT_NAME } },
      });
    });

    it('confirmar dos veces, también a la vez, registra una sola venta y descuenta el stock una vez', async () => {
      const client = await as(alpha.admin);
      const { prepared } = await prepare(client, 'preparar_venta', { items: [{ product: 'Arroz', quantity: 3 }] });
      const before = { sales: await salesOf(alpha), stock: await stockOf(alphaShop.rice.id) };

      const [first, second] = await Promise.all([confirm(client, prepared.key), confirm(client, prepared.key)]);
      const third = await confirm(client, prepared.key);

      expect(first?.isError).toBe(false);
      expect(second).toEqual(first);
      expect(third).toEqual(first);
      expect(await salesOf(alpha)).toBe(before.sales + 1);
      expect(await stockOf(alphaShop.rice.id)).toBe(before.stock - 3);
    });

    it('la venta guarda el costo del producto al confirmar, no el de la vista previa', async () => {
      const client = await as(alpha.admin);
      const { prepared } = await prepare(client, 'preparar_venta', { items: [{ product: 'Arroz', quantity: 2 }] });
      await db().product.update({ where: { id: alphaShop.rice.id }, data: { costPrice: 1_111.11 } });

      const done = await confirm(client, prepared.key);
      await db().product.update({ where: { id: alphaShop.rice.id }, data: { costPrice: 1_000 } });

      expect(done.isError).toBe(false);
      const lines = await db().saleItem.findMany({ where: { saleId: done.data.saleId as string }, select: { unitCost: true } });
      expect(lines.map((line) => Number(line.unitCost))).toEqual([1_111.11]);
    });

    it('nombra a otro vendedor activo, varios medios de pago y un producto por SKU', async () => {
      const client = await as(alpha.admin);
      const sku = (await db().product.findUniqueOrThrow({ where: { id: alphaShop.rice.id } })).sku ?? '';
      const { prepared } = await prepare(client, 'preparar_venta', {
        items: [{ product: sku, quantity: 4 }],
        seller: 'lucía',
        payments: [
          { method: 'Transferencia', amount: 6_000 },
          { amount: 4_000 },
        ],
      });
      expect(prepared.summary).toMatchObject({
        seller: 'Vendedora Lucía',
        total: 10_000,
        payments: [
          { method: 'Transferencia', amount: 6_000 },
          { method: 'Efectivo', amount: 4_000 },
        ],
      });
    });

    it('con varios productos parecidos muestra hasta 3 con precio y stock y no elige ninguno', async () => {
      const answer = await call(await as(alpha.admin), 'preparar_venta', { items: [{ product: 'Nike', quantity: 1 }] });
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('Hay varios productos parecidos a «Nike»');
      expect(answer.text).toContain('Nike Air ($150.000, stock 5)');
      expect(answer.text).toContain('Nike Zoom ($120.000');
    });

    it('a crédito exige vencimiento; con él deja el saldo por cobrar', async () => {
      const client = await as(alpha.admin);
      const missing = await call(client, 'preparar_venta', {
        items: [{ product: 'Nike Zoom', quantity: 1 }],
        customer: '1010',
        credit: true,
      });
      expect(missing.isError).toBe(true);
      expect(missing.text).toContain('necesita la fecha de vencimiento');

      const noCustomer = await call(client, 'preparar_venta', {
        items: [{ product: 'Nike Zoom', quantity: 1 }],
        credit: true,
        dueDate: '2026-12-31',
      });
      expect(noCustomer.isError).toBe(true);
      expect(noCustomer.text).toContain('La venta a crédito necesita un cliente: escoge a quién se le vende');
      expect(await db().sale.count({ where: { organizationId: alpha.organization.id, customerId: null, status: 'PENDING' } })).toBe(0);

      const { prepared, text } = await prepare(client, 'preparar_venta', {
        items: [{ product: 'Nike Zoom', quantity: 1 }],
        customer: '1010',
        credit: true,
        dueDate: '2026-12-31',
        payments: [{ amount: 20_000 }],
      });
      expect(prepared.summary).toMatchObject({ credit: true, dueDate: '2026-12-31', paid: 20_000, balance: 100_000 });
      expect(text).toContain('Saldo por cobrar: $100.000');

      const done = await confirm(client, prepared.key);
      expect(done.data).toMatchObject({ kind: 'sale', credit: true, dueDate: '2026-12-31', balance: 100_000 });
    });

    it('una venta pagada sin cliente se prepara como siempre', async () => {
      const { prepared } = await prepare(await as(alpha.admin), 'preparar_venta', {
        items: [{ product: 'Nike Zoom', quantity: 1 }],
      });
      expect(prepared.summary).toMatchObject({ credit: false, customer: null });
    });

    it('el administrador vende a precio de lista; el propietario cambia el precio y queda auditado con el canal', async () => {
      const denied = await call(await as(alpha.admin), 'preparar_venta', {
        items: [{ product: 'Nike Air', quantity: 1, unitPrice: 100_000 }],
      });
      expect(denied.isError).toBe(true);
      expect(denied.text).toContain('Solo el propietario cambia el precio');

      const owner = await as(alpha.owner);
      const { prepared, text } = await prepare(owner, 'preparar_venta', {
        items: [{ product: 'Nike Air', quantity: 1, unitPrice: 140_000 }],
      });
      expect(text).toContain('precio de lista $150.000');
      const done = await confirm(owner, prepared.key);
      expect(done.isError).toBe(false);

      const discounts = await db().auditLog.findMany({
        where: { organizationId: alpha.organization.id, targetId: done.data.saleId as string, metadata: { path: ['event'], equals: 'sale.discount_applied' } },
      });
      expect(discounts).toHaveLength(1);
      expect(discounts[0]?.metadata).toMatchObject({ channel: 'ASSISTANT', assistant: { clientId: ASSISTANT_CLIENT_ID } });
    });

    it('si el precio cambió desde la vista previa no registra y pide preparar de nuevo', async () => {
      const client = await as(alpha.admin);
      const { prepared } = await prepare(client, 'preparar_venta', { items: [{ product: 'Nike Air', quantity: 1 }] });
      const before = await salesOf(alpha);
      await db().product.update({ where: { id: alphaShop.air.id }, data: { salePrice: 155_000 } });
      try {
        const answer = await confirm(client, prepared.key);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('El precio de Nike Air cambió desde la vista previa');
        expect(answer.text).toContain('Prepara la operación de nuevo');
        expect(await salesOf(alpha)).toBe(before);
      } finally {
        await db().product.update({ where: { id: alphaShop.air.id }, data: { salePrice: 150_000 } });
      }
    });

    it('si desactivan al cliente desde la vista previa no registra la venta', async () => {
      const client = await as(alpha.admin);
      const { prepared } = await prepare(client, 'preparar_venta', {
        items: [{ product: 'Nike Zoom', quantity: 1 }],
        customer: '1010',
      });
      const before = await salesOf(alpha);
      await db().customer.update({ where: { id: alphaShop.customer.id }, data: { isActive: false } });
      try {
        const answer = await confirm(client, prepared.key);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('El cliente está desactivado: no se le puede vender');
        expect(await salesOf(alpha)).toBe(before);
      } finally {
        await db().customer.update({ where: { id: alphaShop.customer.id }, data: { isActive: true } });
      }
    });

    it('si el stock cambió desde la vista previa no registra y pide preparar de nuevo', async () => {
      const client = await as(alpha.admin);
      const { prepared } = await prepare(client, 'preparar_venta', { items: [{ product: 'Nike Air', quantity: 2 }] });
      const stock = await stockOf(alphaShop.air.id);
      await db().product.update({ where: { id: alphaShop.air.id }, data: { currentStock: 1 } });
      try {
        const answer = await confirm(client, prepared.key);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('El stock de Nike Air cambió desde la vista previa');
        expect(await stockOf(alphaShop.air.id)).toBe(1);
        expect(await db().pendingSale.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
      } finally {
        await db().product.update({ where: { id: alphaShop.air.id }, data: { currentStock: stock } });
      }
    });

    it('el administrador sin stock suficiente la deja pendiente de aprobación del propietario', async () => {
      const client = await as(alpha.admin);
      const stock = await stockOf(alphaShop.air.id);
      const { prepared, text } = await prepare(client, 'preparar_venta', {
        items: [{ product: 'Nike Air', quantity: stock + 2 }],
      });
      expect(prepared.summary).toMatchObject({
        outcome: 'APPROVAL',
        shortages: [{ product: 'Nike Air', requested: stock + 2, available: stock, missing: 2 }],
      });
      expect(text).toContain('queda pendiente de aprobación del propietario');

      const done = await confirm(client, prepared.key);
      expect(done.data).toMatchObject({ kind: 'approval', shortages: [{ product: 'Nike Air', missing: 2 }] });
      expect(done.text).toContain('enviada para aprobación');
      expect(await stockOf(alphaShop.air.id)).toBe(stock);
      const pending = await db().pendingSale.findUniqueOrThrow({ where: { id: done.data.pendingSaleId as string } });
      expect(pending).toMatchObject({ status: 'PENDING', requestedById: alpha.admin.id });
      const [requested] = await db().auditLog.findMany({
        where: { targetId: pending.id, metadata: { path: ['event'], equals: 'sale.approval_requested' } },
      });
      expect(requested?.metadata).toMatchObject({ channel: 'ASSISTANT' });

      expect(await confirm(client, prepared.key)).toEqual(done);
      expect(await db().pendingSale.count({ where: { organizationId: alpha.organization.id } })).toBe(1);
    });

    it('el propietario sin stock ve la entrada automática por producto y al confirmar la aprueba', async () => {
      const owner = await as(alpha.owner);
      const stock = await stockOf(alphaShop.air.id);
      const { prepared, text } = await prepare(owner, 'preparar_venta', {
        items: [{ product: 'Nike Air', quantity: stock + 3 }],
      });
      expect(prepared.summary).toMatchObject({ outcome: 'APPROVE_SHORTAGE', shortages: [{ product: 'Nike Air', missing: 3 }] });
      expect(text).toContain('Entrada automática por venta sin stock: 3 de Nike Air');

      const done = await confirm(owner, prepared.key);
      expect(done.data).toMatchObject({ kind: 'sale', entries: [{ product: 'Nike Air', units: 3 }] });
      expect(await stockOf(alphaShop.air.id)).toBe(0);
      await db().product.update({ where: { id: alphaShop.air.id }, data: { currentStock: 5 } });
    });

    it('no vende productos de otra organización', async () => {
      const answer = await call(await as(alpha.admin), 'preparar_venta', {
        items: [{ product: betaShop.zoom.id, quantity: 1 }],
      });
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('No encontré el producto');
    });
  });

  describe('abono', () => {
    it('muestra el saldo que queda, registra una vez y no deja abonar más del saldo', async () => {
      const client = await as(alpha.admin);
      const sale = await prepare(client, 'preparar_venta', {
        items: [{ product: 'Arroz', quantity: 10 }],
        customer: 'Carlos Gómez',
        credit: true,
        dueDate: '2026-12-30',
      });
      const created = await confirm(client, sale.prepared.key);
      const saleNumber = created.data.saleNumber as string;

      const { prepared, text } = await prepare(client, 'preparar_abono', { sale: saleNumber, amount: 10_000 });
      expect(prepared.summary).toEqual({
        saleNumber,
        store: alpha.store.name,
        customer: 'Carlos Gómez',
        method: 'Efectivo',
        amount: 10_000,
        balanceBefore: 25_000,
        balanceAfter: 15_000,
      });
      expect(text).toContain('$25.000 → $15.000');
      expect(await db().salePayment.count({ where: { saleId: created.data.saleId as string } })).toBe(0);

      const done = await confirm(client, prepared.key);
      expect(done.data).toMatchObject({ kind: 'payment', saleNumber, amount: 10_000, balance: 15_000 });
      expect(await confirm(client, prepared.key)).toEqual(done);
      expect(await db().salePayment.count({ where: { saleId: created.data.saleId as string } })).toBe(1);
      expect(await assistantAudit(alpha, 'assistant.payment_added')).toEqual([]);
      expect((await assistantAudit(alpha, 'sale_payment.created')).at(-1)).toMatchObject({
        actorUserId: alpha.admin.id,
        newValues: { saleId: created.data.saleId, amount: 10_000 },
        metadata: { channel: 'ASSISTANT' },
      });

      const more = await call(client, 'preparar_abono', { sale: saleNumber, amount: 20_000 });
      expect(more.isError).toBe(true);
      expect(more.text).toContain('supera el saldo por cobrar');
    });
  });

  describe('ingresos y retiros', () => {
    it('registra el ingreso una sola vez y no deja retirar más del efectivo esperado', async () => {
      const member = await newMember(beta, 'mcp-op-caja');
      await openShiftByAssistant(member, 'Caja 1', 30_000);
      const client = await as(member);

      const { prepared, text } = await prepare(client, 'preparar_ingreso', { amount: 50_000, reason: 'Cambio' });
      expect(prepared.summary).toEqual({ type: 'DEPOSIT', amount: 50_000, reason: 'Cambio', cashRegister: 'Caja 1', store: beta.store.name });
      expect(text).toContain('ingreso de $50.000');
      const movements = { organizationId: beta.organization.id, createdById: member.id };
      expect(await db().cashMovement.count({ where: movements })).toBe(0);

      const done = await confirm(client, prepared.key);
      expect(done.data).toMatchObject({ kind: 'movement', type: 'DEPOSIT', amount: 50_000 });
      expect(await confirm(client, prepared.key)).toEqual(done);
      expect(await db().cashMovement.count({ where: movements })).toBe(1);
      expect(await assistantAudit(beta, 'assistant.cash_movement_recorded')).toEqual([]);
      expect((await assistantAudit(beta, 'cash_movement.created')).at(-1)).toMatchObject({
        actorUserId: member.id,
        newValues: { type: 'DEPOSIT', amount: 50_000, reason: 'Cambio' },
        metadata: { channel: 'ASSISTANT' },
      });

      const over = await call(client, 'preparar_retiro', { amount: 90_000, reason: 'Proveedor' });
      expect(over.isError).toBe(true);
      expect(over.text).toContain('dejaría la caja en negativo');

      const withdrawal = await prepare(client, 'preparar_retiro', { amount: 70_000, reason: 'Proveedor' });
      expect((await confirm(client, withdrawal.prepared.key)).data).toMatchObject({ type: 'WITHDRAWAL', amount: 70_000 });
    });
  });

  describe('turno en cierre', () => {
    it('no prepara ventas, abonos, ingresos ni retiros: «Este turno está en cierre»', async () => {
      const member = await newMember(beta, 'mcp-op-cierre');
      const shiftId = await openShiftByAssistant(member, 'Caja 2', 10_000);
      const client = await as(member);
      const deposit = await prepare(client, 'preparar_ingreso', { amount: 5_000, reason: 'Cambio' });
      await db().cashShift.update({
        where: { id: shiftId },
        data: { status: 'CLOSING', countedCash: 10_000, expectedCash: 10_000, difference: 0 },
      });

      for (const [name, args] of [
        ['preparar_venta', { items: [{ product: 'Arroz', quantity: 1 }] }],
        ['preparar_abono', { sale: 'A-000001', amount: 1_000 }],
        ['preparar_ingreso', { amount: 1_000, reason: 'Cambio' }],
        ['preparar_retiro', { amount: 1_000, reason: 'Proveedor' }],
      ] as const) {
        const answer = await call(client, name, args);
        expect(answer.isError, name).toBe(true);
        expect(answer.text, name).toContain('Este turno está en cierre');
      }
      const late = await confirm(client, deposit.prepared.key);
      expect(late.isError).toBe(true);
      expect(late.text).toContain('Este turno está en cierre');
    });
  });

  describe('la clave', () => {
    const prepareDeposit = async (member: Member, reason: string) =>
      (await prepare(await as(member), 'preparar_ingreso', { amount: 1_000, reason })).prepared;
    const depositsOf = (member: Member, reason: string) =>
      db().cashMovement.count({ where: { createdById: member.id, reason } });

    it('alterada o firmada con otro secreto no registra', async () => {
      const { key } = await prepareDeposit(alpha.admin, 'Clave alterada');
      const [version, payload, signature] = key.split('.');
      const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as { operation: { amount: number } };
      claims.operation.amount = 1_000_000;
      const altered = `${version}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${signature}`;
      const forged = createConfirmationKeys('otro-secreto-que-no-es-el-de-la-api-000').issue(
        keys.read(key) ?? (() => { throw new Error('clave ilegible'); })(),
      ).token;

      for (const bad of [altered, forged, `${key}x`, 'no-es-una-clave']) {
        const answer = await confirm(await as(alpha.admin), bad);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('Esa clave no es válida');
      }
      expect(await depositsOf(alpha.admin, 'Clave alterada')).toBe(0);
    });

    it('vencida no registra; si ya se había confirmado, devuelve lo registrado', async () => {
      const client = await as(alpha.admin);
      const pending = await prepareDeposit(alpha.admin, 'Clave vencida');
      const confirmed = await prepareDeposit(alpha.admin, 'Clave vencida');
      const done = await confirm(client, confirmed.key);
      expect(done.isError).toBe(false);

      clock.offset = ELEVEN_MINUTES;
      try {
        const answer = await confirm(client, pending.key);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('La vista previa venció');
        expect(await confirm(client, confirmed.key)).toEqual(done);
      } finally {
        clock.offset = 0;
      }
      expect(await depositsOf(alpha.admin, 'Clave vencida')).toBe(1);
    });

    it('de otra persona o de otra conexión no registra', async () => {
      const { key } = await prepareDeposit(alpha.admin, 'Clave ajena');

      const owner = await confirm(await as(alpha.owner), key);
      expect(owner.isError).toBe(true);
      expect(owner.text).toContain('otra persona');

      const betaOwner = await confirm(await as(beta.owner), key);
      expect(betaOwner.isError).toBe(true);
      expect(betaOwner.text).toContain('otra persona');

      const second = await connect({ email: alpha.admin.email, clientId: SECOND_ASSISTANT_CLIENT_ID });
      const otherConnection = await confirm(second, key);
      expect(otherConnection.isError).toBe(true);
      expect(otherConnection.text).toContain('otra conexión');

      expect(await depositsOf(alpha.admin, 'Clave ajena')).toBe(0);
    });
  });

  describe('dos tiendas que repiten el nombre de la caja y el número de la venta (#463)', () => {
    const SALE_NUMBER = 'A-000001';

    const twinStores = async (label: string) => {
      const tenant = await fixtures.createTenant(label);
      const organizationId = tenant.organization.id;
      const centro = tenant.store;
      const norte = await db().store.create({
        data: { organizationId, name: 'Sucursal Norte', address: 'Calle 2' },
        select: { id: true, name: true },
      });
      const register = (storeId: string, name: string) =>
        db().cashRegister.create({ data: { organizationId, storeId, name }, select: { id: true } });
      const seller = await db().seller.create({ data: { organizationId, name: 'Vendedora Lucía' } });
      await db().paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } });

      const sides = [];
      for (const store of [centro, norte]) {
        const first = await register(store.id, 'Caja 1');
        const second = await register(store.id, 'Caja 2');
        const past = await db().cashShift.create({
          data: { organizationId, cashRegisterId: second.id, openedById: tenant.owner.id, base: 0 },
        });
        const sale = await db().sale.create({
          data: {
            organizationId,
            storeId: store.id,
            saleNumber: SALE_NUMBER,
            userId: tenant.owner.id,
            sellerId: seller.id,
            shiftId: past.id,
            subtotal: 30_000,
            total: 30_000,
            status: 'PENDING',
            dueDate: new Date('2027-12-30T05:00:00Z'),
          },
          select: { id: true },
        });
        await db().cashShift.update({
          where: { id: past.id },
          data: {
            status: 'CLOSED',
            countedCash: 0,
            expectedCash: 0,
            difference: 0,
            closedAt: new Date(),
            closedById: tenant.owner.id,
          },
        });
        sides.push({ store, first, second, sale });
      }
      const [own, other] = sides;
      if (!own || !other) throw new Error('faltan tiendas');
      return { tenant, own, other };
    };

    const shiftsOpenedBy = (member: Member) =>
      db().cashShift.findMany({ where: { openedById: member.id, status: 'OPEN' }, select: { cashRegisterId: true } });

    describe('apertura', () => {
      let twins: Awaited<ReturnType<typeof twinStores>>;

      beforeAll(async () => {
        twins = await twinStores('mcp-op-gemelas-caja');
      });

      it('sin la tienda dice entre cuáles elegir; con ella abre la caja de esa tienda', async () => {
        const { tenant, own, other } = twins;
        const client = await as(tenant.owner);

        const asked = await call(client, 'preparar_apertura', { cashRegister: 'caja 1', base: 10_000 });
        expect(asked.isError).toBe(true);
        expect(asked.text).toContain(`en varias tiendas: ${other.store.name}, ${own.store.name}. ¿De qué tienda?`);

        const { prepared } = await prepare(client, 'preparar_apertura', {
          cashRegister: 'caja 1',
          store: 'norte',
          base: 10_000,
        });
        expect(prepared.summary).toMatchObject({ cashRegister: 'Caja 1', store: other.store.name });
        expect((await confirm(client, prepared.key)).isError).toBe(false);
        expect(await shiftsOpenedBy(tenant.owner)).toEqual([{ cashRegisterId: other.first.id }]);
      });

      it('el administrador solo puede nombrar su tienda', async () => {
        const { tenant, own, other } = twins;
        const client = await as(tenant.admin);

        const refused = await call(client, 'preparar_apertura', {
          cashRegister: 'Caja 1',
          store: other.store.name,
          base: 0,
        });
        expect(refused.isError).toBe(true);
        expect(refused.text).toContain('Solo puedes nombrar tu tienda asignada');

        for (const store of [undefined, own.store.name]) {
          const { prepared } = await prepare(client, 'preparar_apertura', { cashRegister: 'Caja 1', store, base: 0 });
          expect(prepared.summary).toMatchObject({ store: own.store.name });
        }
      });
    });

    describe('abono', () => {
      let twins: Awaited<ReturnType<typeof twinStores>>;

      beforeAll(async () => {
        twins = await twinStores('mcp-op-gemelas-venta');
        const { tenant, own, other } = twins;
        for (const [member, cashRegisterId] of [
          [tenant.admin, own.first.id],
          [tenant.owner, other.first.id],
        ] as const) {
          await db().cashShift.create({
            data: { organizationId: tenant.organization.id, cashRegisterId, openedById: member.id, base: 0 },
          });
        }
      });

      const paymentsOf = (saleId: string) => db().salePayment.count({ where: { saleId } });

      it('sin la tienda dice entre cuáles elegir; con ella abona a la venta de esa tienda', async () => {
        const { tenant, own, other } = twins;
        const client = await as(tenant.owner);

        const asked = await call(client, 'preparar_abono', { sale: SALE_NUMBER, amount: 5_000 });
        expect(asked.isError).toBe(true);
        expect(asked.text).toContain(`en varias tiendas: ${other.store.name}, ${own.store.name}. ¿De qué tienda?`);

        const { prepared, text } = await prepare(client, 'preparar_abono', {
          sale: SALE_NUMBER,
          store: 'norte',
          amount: 5_000,
        });
        expect(prepared.summary).toMatchObject({ store: other.store.name, balanceAfter: 25_000 });
        expect(text).toContain(`${SALE_NUMBER} (${other.store.name})`);
        expect((await confirm(client, prepared.key)).isError).toBe(false);
        expect([await paymentsOf(own.sale.id), await paymentsOf(other.sale.id)]).toEqual([0, 1]);
      });

      it('el administrador abona a la de su tienda sin decirla y no puede nombrar otra', async () => {
        const { tenant, own, other } = twins;
        const client = await as(tenant.admin);

        const refused = await call(client, 'preparar_abono', {
          sale: SALE_NUMBER,
          store: other.store.name,
          amount: 1_000,
        });
        expect(refused.isError).toBe(true);
        expect(refused.text).toContain('Solo puedes nombrar tu tienda asignada');

        for (const store of [undefined, own.store.name]) {
          const { prepared } = await prepare(client, 'preparar_abono', { sale: SALE_NUMBER, store, amount: 1_000 });
          expect(prepared.summary).toMatchObject({ store: own.store.name, balanceBefore: 30_000 });
        }
      });
    });
  });

  describe('una tienda activa y una desactivada (#511)', () => {
    const SALE_NUMBER = 'A-000001';
    let tenant: Tenant;
    let closed: { id: string; name: string };
    let saleId: string;

    beforeAll(async () => {
      tenant = await fixtures.createTenant('mcp-op-desactivada');
      const organizationId = tenant.organization.id;
      closed = await db().store.create({
        data: { organizationId, name: 'Bodega Vieja', address: 'Calle 3', isActive: false },
        select: { id: true, name: true },
      });
      const register = (storeId: string, name: string) =>
        db().cashRegister.create({ data: { organizationId, storeId, name }, select: { id: true } });
      await register(tenant.store.id, 'Caja 1');
      const old = await register(closed.id, 'Caja vieja');
      const seller = await db().seller.create({ data: { organizationId, name: 'Vendedora Lucía' } });
      await db().paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } });
      const past = await db().cashShift.create({
        data: { organizationId, cashRegisterId: old.id, openedById: tenant.owner.id, base: 0 },
      });
      const sale = await db().sale.create({
        data: {
          organizationId,
          storeId: closed.id,
          saleNumber: SALE_NUMBER,
          userId: tenant.owner.id,
          sellerId: seller.id,
          shiftId: past.id,
          subtotal: 30_000,
          total: 30_000,
          status: 'PENDING',
          dueDate: new Date('2027-12-30T05:00:00Z'),
        },
        select: { id: true },
      });
      saleId = sale.id;
      await db().cashShift.update({
        where: { id: past.id },
        data: {
          status: 'CLOSED',
          countedCash: 0,
          expectedCash: 0,
          difference: 0,
          closedAt: new Date(),
          closedById: tenant.owner.id,
        },
      });
    });

    const storeList = () => `Tus tiendas: ${tenant.store.name}, ${closed.name} (inactiva).`;

    it('las consultas la aceptan por su nombre y la lista la marca «(inactiva)» al final', async () => {
      const client = await as(tenant.owner);

      for (const name of ['ventas_de_hoy', 'resumen_ventas', 'ventas_por_aprobar', 'alertas_stock']) {
        const named = await call(client, name, { store: 'bodega' });
        expect(named.isError, `${name}: ${named.text}`).toBe(false);

        const unknown = await call(client, name, { store: 'no existe' });
        expect(unknown.text, name).toContain(storeList());
      }
    });

    it('al preparar una apertura la lista solo trae las activas y nombrar la desactivada lo dice', async () => {
      const client = await as(tenant.owner);

      const unknown = await call(client, 'preparar_apertura', { store: 'no existe', base: 0 });
      expect(unknown.text).toContain(`Tus tiendas: ${tenant.store.name}.`);
      expect(unknown.text).not.toContain(closed.name);

      for (const store of [closed.name, 'bodega']) {
        const refused = await call(client, 'preparar_apertura', { store, base: 0 });
        expect(refused.isError).toBe(true);
        expect(refused.text).toContain(
          `La tienda «${closed.name}» está desactivada: no se puede abrir un turno en ella.`,
        );
      }
    });

    it('al administrador nombrar la desactivada le responde como con cualquier tienda ajena', async () => {
      const refused = await call(await as(tenant.admin), 'preparar_apertura', { store: closed.name, base: 0 });
      expect(refused.text).toContain('Solo puedes nombrar tu tienda asignada');
    });

    it('abona a la venta de la tienda desactivada, nombrándola', async () => {
      const client = await as(tenant.owner);
      const { prepared: opening } = await prepare(client, 'preparar_apertura', { store: tenant.store.name, base: 0 });
      expect((await confirm(client, opening.key)).isError).toBe(false);

      const unknown = await call(client, 'preparar_abono', { sale: SALE_NUMBER, store: 'no existe', amount: 1_000 });
      expect(unknown.text).toContain(storeList());

      const { prepared } = await prepare(client, 'preparar_abono', {
        sale: SALE_NUMBER,
        store: 'bodega',
        amount: 1_000,
      });
      expect(prepared.summary).toMatchObject({ store: closed.name, balanceAfter: 29_000 });
      expect((await confirm(client, prepared.key)).isError).toBe(false);
      expect(await db().salePayment.count({ where: { saleId } })).toBe(1);
    });

    it('si el número de venta se repite, marca la tienda desactivada al final', async () => {
      const organizationId = tenant.organization.id;
      const twin = await db().sale.findUniqueOrThrow({ where: { id: saleId } });
      const open = await db().cashShift.findFirstOrThrow({
        where: { organizationId, openedById: tenant.owner.id, status: 'OPEN' },
        select: { id: true },
      });
      await db().sale.create({
        data: {
          organizationId,
          storeId: tenant.store.id,
          saleNumber: SALE_NUMBER,
          userId: twin.userId,
          sellerId: twin.sellerId,
          shiftId: open.id,
          subtotal: 30_000,
          total: 30_000,
          status: 'PENDING',
          dueDate: new Date('2027-12-30T05:00:00Z'),
        },
      });

      const asked = await call(await as(tenant.owner), 'preparar_abono', { sale: SALE_NUMBER, amount: 1_000 });
      expect(asked.text).toContain(`en varias tiendas: ${tenant.store.name}, ${closed.name} (inactiva). ¿De qué tienda?`);
    });
  });

  describe('nombres escritos sin tilde (#524)', () => {
    const SALE_NUMBER = 'A-000001';

    const storesNamed = async (label: string, first: string, second: string, registers: [string, string]) => {
      const tenant = await fixtures.createTenant(label);
      const organizationId = tenant.organization.id;
      const own = await db().store.update({
        where: { id: tenant.store.id },
        data: { name: first },
        select: { id: true, name: true },
      });
      const other = await db().store.create({
        data: { organizationId, name: second, address: 'Calle 4' },
        select: { id: true, name: true },
      });
      const register = (storeId: string, name: string) =>
        db().cashRegister.create({ data: { organizationId, storeId, name }, select: { id: true } });
      await register(own.id, registers[0]);
      await register(own.id, registers[1]);
      const spare = await register(other.id, 'Caja de apoyo');
      const seller = await db().seller.create({ data: { organizationId, name: 'Vendedora Lucía' } });
      await db().paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } });
      const past = await db().cashShift.create({
        data: { organizationId, cashRegisterId: spare.id, openedById: tenant.owner.id, base: 0 },
      });
      await db().sale.create({
        data: {
          organizationId,
          storeId: own.id,
          saleNumber: SALE_NUMBER,
          userId: tenant.owner.id,
          sellerId: seller.id,
          shiftId: past.id,
          subtotal: 30_000,
          total: 30_000,
          status: 'PENDING',
          dueDate: new Date('2027-12-30T05:00:00Z'),
        },
      });
      await db().cashShift.update({
        where: { id: past.id },
        data: {
          status: 'CLOSED',
          countedCash: 0,
          expectedCash: 0,
          difference: 0,
          closedAt: new Date(),
          closedById: tenant.owner.id,
        },
      });
      return { tenant, own, other };
    };

    const QUERIES = ['ventas_de_hoy', 'resumen_ventas', 'ventas_por_aprobar', 'alertas_stock'];
    const UNKNOWN_STORE = 'No sé cuál tienda es';

    describe('una tienda y una caja con tilde', () => {
      let shop: Awaited<ReturnType<typeof storesNamed>>;

      beforeAll(async () => {
        shop = await storesNamed('mcp-op-sin-tilde', 'Web Álamo Ño', 'Centro', ['Cájá Única', 'Caja 2']);
      });

      it('las consultas reconocen «alamo»', async () => {
        const client = await as(shop.tenant.owner);
        for (const name of QUERIES) {
          const named = await call(client, name, { store: 'alamo' });
          expect(named.isError, `${name}: ${named.text}`).toBe(false);
        }
      });

      it('la ñ no es una tilde: «no» no encuentra «Ño»', async () => {
        const unknown = await call(await as(shop.tenant.owner), 'ventas_de_hoy', { store: 'alamo no' });
        expect(unknown.text).toContain(UNKNOWN_STORE);
      });

      it('el administrador nombra su tienda sin tilde y no puede nombrar otra', async () => {
        const client = await as(shop.tenant.admin);

        const { prepared } = await prepare(client, 'preparar_apertura', { cashRegister: 'unica', store: 'alamo', base: 0 });
        expect(prepared.summary).toMatchObject({ store: shop.own.name });

        const refused = await call(client, 'preparar_apertura', { store: 'centro', base: 0 });
        expect(refused.text).toContain('Solo puedes nombrar tu tienda asignada');
      });

      it('preparar_apertura y preparar_abono reconocen la tienda y la caja sin tilde', async () => {
        const { tenant, own } = shop;
        const client = await as(tenant.owner);

        for (const cashRegister of ['caja unica', 'UNIC']) {
          const { prepared } = await prepare(client, 'preparar_apertura', { cashRegister, store: 'alamo', base: 0 });
          expect(prepared.summary).toMatchObject({ cashRegister: 'Cájá Única', store: own.name });
        }

        const { prepared: opening } = await prepare(client, 'preparar_apertura', { cashRegister: 'unica', base: 0 });
        expect((await confirm(client, opening.key)).isError).toBe(false);
        const { prepared: payment } = await prepare(client, 'preparar_abono', {
          sale: SALE_NUMBER,
          store: 'alamo',
          amount: 1_000,
        });
        expect(payment.summary).toMatchObject({ store: own.name });
      });
    });

    describe('dos nombres que solo difieren en la tilde', () => {
      let twins: Awaited<ReturnType<typeof storesNamed>>;

      beforeAll(async () => {
        twins = await storesNamed('mcp-op-gemelas-tilde', 'Álamo', 'Alamo', ['Caja Álamo', 'Caja Alamo']);
      });

      it('el nombre escrito igual elige su tienda y si no hay, se pregunta cuál', async () => {
        const { tenant, own, other } = twins;
        const client = await as(tenant.owner);

        for (const [store, expected] of [
          ['alamo', other.name],
          ['ÁLAMO', own.name],
          ['Álamo'.normalize('NFD'), own.name],
        ] as const) {
          const { data } = await call(client, 'ventas_de_hoy', { store });
          expect(data.store, store).toBe(expected);
        }

        const asked = await call(client, 'ventas_de_hoy', { store: 'alámo' });
        expect(asked.isError).toBe(true);
        expect(asked.text).toContain(UNKNOWN_STORE);
      });

      it('el nombre escrito igual elige su caja y si no hay, se pregunta cuál', async () => {
        const { tenant } = twins;
        const client = await as(tenant.owner);

        for (const cashRegister of ['Caja Álamo', 'Caja Alamo']) {
          const { prepared } = await prepare(client, 'preparar_apertura', {
            cashRegister: cashRegister.toLowerCase(),
            base: 0,
          });
          expect(prepared.summary).toMatchObject({ cashRegister });
        }

        const asked = await call(client, 'preparar_apertura', { cashRegister: 'caja alámo', base: 0 });
        expect(asked.text).toContain('Hay varias cajas parecidas');
      });

      it('al administrador el nombre exacto de la otra tienda le sigue siendo ajeno', async () => {
        const refused = await call(await as(twins.tenant.admin), 'ventas_de_hoy', { store: 'alamo' });
        expect(refused.text).toContain('Solo puedes ver las ventas de tu tienda asignada');
      });
    });

    it('una caja repetida en dos tiendas con y sin tilde pregunta de qué tienda', async () => {
      const { tenant, other } = await storesNamed('mcp-op-caja-tilde', 'Centro', 'Norte', ['Caja Río', 'Caja 2']);
      await db().cashRegister.create({
        data: { organizationId: tenant.organization.id, storeId: other.id, name: 'Caja Rio' },
      });

      const asked = await call(await as(tenant.owner), 'preparar_apertura', { cashRegister: 'caja rìo', base: 0 });
      expect(asked.text).toContain('en varias tiendas: Centro, Norte. ¿De qué tienda?');
    });
  });

  describe('con permiso Consultar', () => {
    it('ni prepara ni confirma: el permiso no alcanza', async () => {
      const operar = await as(alpha.admin);
      const { prepared } = await prepare(operar, 'preparar_ingreso', { amount: 1_000, reason: 'Con Consultar' });
      const consultar = await connect({ email: alpha.admin.email, operate: false, clientId: SECOND_ASSISTANT_CLIENT_ID });

      for (const [name, args] of [
        ['preparar_venta', { items: [{ product: 'Arroz', quantity: 1 }] }],
        ['preparar_abono', { sale: 'A-000001', amount: 1_000 }],
        ['preparar_apertura', { base: 0 }],
        ['preparar_ingreso', { amount: 1_000, reason: 'Cambio' }],
        ['preparar_retiro', { amount: 1_000, reason: 'Cambio' }],
        ['confirmar', { key: prepared.key }],
      ] as const) {
        const answer = await call(consultar, name, args);
        expect(answer.isError, name).toBe(true);
        expect(answer.text, name).toContain('Con el permiso Consultar no puedo registrar nada');
      }
      expect(await db().cashMovement.count({ where: { reason: 'Con Consultar' } })).toBe(0);
    });
  });
});
