import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { createApp } from '../app.js';
import { createTenantFixtures, type Member, type Tenant } from '../test/fixtures.js';
import { connectAssistant, fakeMetadataTransport, idIn, listenFirst } from '../test/assistant.js';
import { createConfirmationKeys } from './confirmation-key.js';

const SECRET = 'test-confirmation-secret-0123456789abcdef';

interface Answer {
  text: string;
  data: Record<string, unknown>;
  isError: boolean;
}

interface Stock {
  id: string;
  name: string;
}

describe('asistente por MCP: recibir una compra (#727)', { timeout: 60_000 }, () => {
  const metadata = fakeMetadataTransport();
  const keys = createConfirmationKeys(SECRET);
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  const clients: Client[] = [];
  const connections = new Map<string, Client>();
  let counter = 0;

  const as = async (member: Member) => {
    const cached = connections.get(member.email);
    if (cached) return cached;
    const { client } = await connectAssistant(api.url, { email: member.email, operate: true });
    if (!client) throw new Error('sin cliente');
    clients.push(client);
    connections.set(member.email, client);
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

  const product = (tenant: Tenant, name: string, costPrice: number, salePrice: number, currentStock: number): Promise<Stock> =>
    db().product.create({
      data: { organizationId: tenant.organization.id, name, costPrice, salePrice, currentStock },
      select: { id: true, name: true },
    });

  const purchaseOf = async (
    tenant: Tenant,
    supplierId: string,
    items: { productId: string; quantity: number; unitPrice: number }[],
    status: 'PENDING' | 'RECEIVED' | 'CANCELLED' = 'PENDING',
  ) => {
    counter += 1;
    const total = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const created = await db().purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId,
        purchaseNumber: `C-${tenant.organization.id.slice(-6)}-${counter}`,
        total,
        status,
      },
    });
    for (const item of items) {
      await db().purchaseItem.create({
        data: { purchaseId: created.id, productId: item.productId, quantity: item.quantity, unitPrice: item.unitPrice, subtotal: item.quantity * item.unitPrice },
      });
    }
    return created;
  };

  const snapshot = async (productIds: string[], purchaseId: string) => ({
    products: await db().product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, currentStock: true, costPrice: true },
      orderBy: { id: 'asc' },
    }),
    purchase: await db().purchase.findUniqueOrThrow({ where: { id: purchaseId }, select: { status: true, receivedDate: true } }),
    movements: await db().stockMovement.count({ where: { productId: { in: productIds } } }),
    audits: await db().auditLog.count({ where: { targetId: purchaseId } }),
  });

  let sol: { id: string };
  let shoe: Stock;
  let shirt: Stock;
  let sock: Stock;

  beforeAll(async () => {
    api = await listenFirst();
    const app = createApp({ apiUrl: api.url, fetchClientMetadata: metadata.fetchClientMetadata, confirmationKeys: keys });
    api.serve(app);
    fixtures = createTenantFixtures(app);
    alpha = await fixtures.createTenant('mcp-rc-alfa');
    beta = await fixtures.createTenant('mcp-rc-beta');
    sol = await db().supplier.create({ data: { organizationId: alpha.organization.id, name: 'Distribuidora Sol' } });
    shoe = await product(alpha, 'Nike Zoom', 1_000, 1_500, 10);
    shirt = await product(alpha, 'Camisa Polo', 900, 800, 5);
    sock = await product(alpha, 'Medias', 100, 300, 20);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  it('preparar_recepcion es de solo lectura y confirmar sigue siendo la única que escribe', async () => {
    const { tools } = await (await as(alpha.owner)).listTools();
    expect(tools.find((tool) => tool.name === 'preparar_recepcion')?.annotations).toMatchObject({ readOnlyHint: true });
  });

  it('compras_pendientes trae el id de la compra en el texto, para prepararla', async () => {
    const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 1, unitPrice: 100 }]);
    const answer = await call(await as(alpha.owner), 'compras_pendientes');
    expect(answer.text).toContain(pending.id);
    await db().purchase.update({ where: { id: pending.id }, data: { status: 'CANCELLED' } });
  });

  it('prepara sin escribir y al confirmar recibe una sola vez y cuenta los productos bajo el costo', async () => {
    const pending = await purchaseOf(alpha, sol.id, [
      { productId: shoe.id, quantity: 10, unitPrice: 3_000 },
      { productId: shirt.id, quantity: 5, unitPrice: 900 },
      { productId: sock.id, quantity: 20, unitPrice: 100 },
    ]);
    const ids = [shoe.id, shirt.id, sock.id];
    const before = await snapshot(ids, pending.id);
    const owner = await as(alpha.owner);

    const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
    expect(preview.isError).toBe(false);
    expect(preview.data).toMatchObject({
      summary: {
        purchaseId: pending.id,
        supplier: 'Distribuidora Sol',
        total: 30_000 + 4_500 + 2_000,
        items: [
          { product: 'Nike Zoom', quantity: 10, unitCost: 3_000 },
          { product: 'Camisa Polo', quantity: 5, unitCost: 900 },
          { product: 'Medias', quantity: 20, unitCost: 100 },
        ],
      },
    });
    expect(preview.text).toContain('Todavía no se ha registrado nada');
    expect(await snapshot(ids, pending.id)).toEqual(before);

    const key = (preview.data as { key: string }).key;
    const [first, second] = await Promise.all([call(owner, 'confirmar', { key }), call(owner, 'confirmar', { key })]);
    expect(first.isError).toBe(false);
    expect(second).toEqual(first);
    expect(await call(owner, 'confirmar', { key })).toEqual(first);

    expect(first.data).toMatchObject({
      kind: 'received',
      purchaseId: pending.id,
      supplier: 'Distribuidora Sol',
      total: 36_500,
      belowCost: [
        { product: 'Nike Zoom', costPrice: 2_000, salePrice: 1_500, lossPerUnit: 500, alreadyBelowCost: false },
        { product: 'Camisa Polo', costPrice: 900, salePrice: 800, lossPerUnit: 100, alreadyBelowCost: true },
      ],
    });
    expect(first.text).toContain('Nike Zoom');
    expect(first.text).toContain('Camisa Polo');
    expect(first.text.split('Quedaron')[1]).not.toContain('Medias');

    const after = await snapshot(ids, pending.id);
    expect(after.purchase.status).toBe('RECEIVED');
    expect(after.products.find((row) => row.id === shoe.id)).toMatchObject({ currentStock: 20 });
    expect(Number(after.products.find((row) => row.id === shoe.id)?.costPrice)).toBe(2_000);
    expect(after.products.find((row) => row.id === shirt.id)).toMatchObject({ currentStock: 10 });
    expect(after.movements).toBe(before.movements + 3);

    const received = await db().auditLog.findMany({
      where: { targetId: pending.id, metadata: { path: ['event'], equals: 'purchase.received' } },
    });
    expect(received).toHaveLength(1);
    expect(received[0]?.metadata).toMatchObject({ channel: 'ASSISTANT' });
  });

  it('sin productos bajo el costo no los menciona', async () => {
    const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 4, unitPrice: 100 }]);
    const owner = await as(alpha.owner);
    const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
    const done = await call(owner, 'confirmar', { key: (preview.data as { key: string }).key });
    expect(done.isError).toBe(false);
    expect(done.data).toMatchObject({ kind: 'received', belowCost: [] });
    expect(done.text).not.toMatch(/bajo el costo/i);
  });

  it('una compra recibida, cancelada o de otra organización da un error y no escribe nada', async () => {
    const received = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 1, unitPrice: 100 }], 'RECEIVED');
    const cancelled = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 1, unitPrice: 100 }], 'CANCELLED');
    const betaSupplier = await db().supplier.create({ data: { organizationId: beta.organization.id, name: 'Proveedor Beta' } });
    const betaProduct = await product(beta, 'Arroz', 100, 200, 1);
    const foreign = await purchaseOf(beta, betaSupplier.id, [{ productId: betaProduct.id, quantity: 1, unitPrice: 100 }]);
    const owner = await as(alpha.owner);
    const before = await snapshot([sock.id], received.id);

    for (const [id, message] of [
      [received.id, 'ya fue recibida'],
      [cancelled.id, 'cancelada'],
      [foreign.id, 'no encontrada'],
      ['no-es-un-id', 'no encontrada'],
    ] as const) {
      const answer = await call(owner, 'preparar_recepcion', { purchase: id });
      expect(answer.isError, id).toBe(true);
      expect(answer.text.toLowerCase(), id).toContain(message);
    }
    expect(await snapshot([sock.id], received.id)).toEqual(before);
    expect((await snapshot([betaProduct.id], foreign.id)).purchase.status).toBe('PENDING');
  });

  it('una compra que se cancela entre los dos pasos no se recibe', async () => {
    const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 2, unitPrice: 100 }]);
    const owner = await as(alpha.owner);
    const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
    await db().purchase.update({ where: { id: pending.id }, data: { status: 'CANCELLED' } });
    const before = await snapshot([sock.id], pending.id);

    const done = await call(owner, 'confirmar', { key: (preview.data as { key: string }).key });
    expect(done.isError).toBe(true);
    expect(done.text).toContain('cancelada');
    expect(await snapshot([sock.id], pending.id)).toEqual(before);
  });

  it('el administrador recibe un error legible y no escribe nada', async () => {
    const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 2, unitPrice: 100 }]);
    const before = await snapshot([sock.id], pending.id);
    const answer = await call(await as(alpha.admin), 'preparar_recepcion', { purchase: pending.id });
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('propietario');
    expect(await snapshot([sock.id], pending.id)).toEqual(before);
  });

  describe('lo que queda debiendo', () => {
    let transfer: { id: string };
    beforeAll(async () => {
      transfer = await db().paymentMethod.create({
        data: { organizationId: alpha.organization.id, name: 'Transferencia', type: 'TRANSFER' },
      });
    });

    const advance = async (purchaseId: string, amount: number) => {
      await db().supplierPayment.create({
        data: {
          organizationId: alpha.organization.id,
          supplierId: sol.id,
          purchaseId,
          paymentDate: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`),
          amount,
          paymentMethodId: transfer.id,
          createdById: alpha.owner.id,
        },
      });
    };

    const payments = (purchaseId: string) => db().supplierPayment.findMany({ where: { purchaseId, isDeleted: false } });

    it('sin anticipos, la vista previa y la confirmación dicen que queda debiendo el total, sin plan', async () => {
      const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 10, unitPrice: 100 }]);
      const owner = await as(alpha.owner);
      const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
      expect(preview.data).toMatchObject({ summary: { total: 1_000, paid: 0, balance: 1_000 } });
      expect(preview.text).toContain('Quedarás debiendo $1.000 a Distribuidora Sol, sin plan de pagos');
      expect(preview.text).toContain('no registra ningún pago');

      const done = await call(owner, 'confirmar', { key: (preview.data as { key: string }).key });
      expect(done.data).toMatchObject({ kind: 'received', total: 1_000, paid: 0, balance: 1_000 });
      expect(done.text).toContain('Quedó debiendo $1.000 a Distribuidora Sol, sin plan de pagos');
      expect(await payments(pending.id)).toHaveLength(0);
      const after = await db().purchase.findUniqueOrThrow({
        where: { id: pending.id },
        select: { status: true, paymentsTracked: true, planFrequency: true },
      });
      expect(after).toEqual({ status: 'RECEIVED', paymentsTracked: true, planFrequency: null });
    });

    it('con anticipos, muestra lo anticipado y el saldo ya descontado, y no escribe ningún pago', async () => {
      const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 50, unitPrice: 200 }]);
      await advance(pending.id, 3_000);
      await advance(pending.id, 2_500);
      const owner = await as(alpha.owner);
      const before = await payments(pending.id);

      const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
      expect(preview.data).toMatchObject({ summary: { total: 10_000, paid: 5_500, balance: 4_500 } });
      expect(preview.text).toContain('Anticipos: $5.500');
      expect(preview.text).toContain('Quedarás debiendo $4.500 a Distribuidora Sol, sin plan de pagos');
      expect(await payments(pending.id)).toHaveLength(before.length);

      const done = await call(owner, 'confirmar', { key: (preview.data as { key: string }).key });
      expect(done.data).toMatchObject({ kind: 'received', total: 10_000, paid: 5_500, balance: 4_500 });
      expect(done.text).toContain('Anticipos: $5.500');
      expect(done.text).toContain('Quedó debiendo $4.500 a Distribuidora Sol, sin plan de pagos');
      expect(await payments(pending.id)).toHaveLength(2);
    });

    it('si los anticipos cubren el total, queda pagada y no debe nada', async () => {
      const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 10, unitPrice: 100 }]);
      await advance(pending.id, 1_000);
      const owner = await as(alpha.owner);
      const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
      expect(preview.data).toMatchObject({ summary: { total: 1_000, paid: 1_000, balance: 0 } });
      expect(preview.text).toContain('Los anticipos cubren el total: la compra queda pagada');
      expect(preview.text).not.toContain('debiendo');

      const done = await call(owner, 'confirmar', { key: (preview.data as { key: string }).key });
      expect(done.data).toMatchObject({ kind: 'received', paid: 1_000, balance: 0 });
      expect(done.text).toContain('quedó pagada');
      expect(done.text).not.toContain('debiendo');
    });

    it('el saldo del asistente es el que luego cuenta cuentas_por_pagar', async () => {
      const owner = await as(alpha.owner);
      const before = await call(owner, 'cuentas_por_pagar');
      const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 25, unitPrice: 400 }]);
      await advance(pending.id, 4_000);
      const preview = await call(owner, 'preparar_recepcion', { purchase: pending.id });
      expect(preview.data).toMatchObject({ summary: { total: 10_000, paid: 4_000, balance: 6_000 } });
      await call(owner, 'confirmar', { key: (preview.data as { key: string }).key });
      const after = await call(owner, 'cuentas_por_pagar');
      expect((after.data.total as number) - (before.data.total as number)).toBe(6_000);
    });
  });

  it('el id de compras_pendientes sirve tal cual para preparar', async () => {
    const pending = await purchaseOf(alpha, sol.id, [{ productId: sock.id, quantity: 3, unitPrice: 100 }]);
    const owner = await as(alpha.owner);
    const list = await call(owner, 'compras_pendientes');
    const preview = await call(owner, 'preparar_recepcion', { purchase: idIn(list.text, 'Distribuidora Sol') });
    expect(preview.isError).toBe(false);
    expect(preview.data).toMatchObject({ summary: { purchaseId: expect.any(String) } });
    await db().purchase.update({ where: { id: pending.id }, data: { status: 'CANCELLED' } });
  });
});
