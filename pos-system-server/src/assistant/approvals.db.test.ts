import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import request from 'supertest';
import type { Prisma } from '@pos/core/prisma/client';
import { createApp } from '../app.js';
import { APP_HEADERS, createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import {
  ASSISTANT_CLIENT_ID,
  ASSISTANT_NAME,
  connectAssistant,
  fakeMetadataTransport,
  listenFirst,
  SECOND_ASSISTANT_CLIENT_ID,
} from '../test/assistant.js';
import { createConfirmationKeys } from './confirmation-key.js';

/**
 * Ventas por aprobar through the assistant (#335): the official MCP client
 * against the API on a throwaway PostgreSQL, with an owner and administrators in
 * two organizations. What a test checks is what the assistant reads and what
 * stays in the database.
 */
const SECRET = 'test-confirmation-secret-0123456789abcdef';
const ELEVEN_MINUTES = 11 * 60 * 1000;

interface Answer {
  text: string;
  data: Record<string, unknown>;
  isError: boolean;
}

interface Prepared {
  key: string;
  summary: Record<string, unknown>;
}

interface Shop {
  shoeId: string;
  cash: string;
}

describe('asistente por MCP: ventas por aprobar (#335)', { timeout: 60_000 }, () => {
  const metadata = fakeMetadataTransport();
  const clock = { offset: 0 };
  const keys = createConfirmationKeys(SECRET, () => Date.now() + clock.offset);
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let app: ReturnType<typeof createApp>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaShop: Shop;
  /** A second administrator of Alpha, in another store. */
  let north: { admin: Member; storeName: string };
  const clients: Client[] = [];
  const connections = new Map<string, Client>();

  const connect = async (choices: Parameters<typeof connectAssistant>[1]) => {
    const { client } = await connectAssistant(api.url, choices);
    if (!client) throw new Error('sin cliente');
    clients.push(client);
    return client;
  };

  const as = async (member: Member) => {
    const cached = connections.get(member.email);
    if (cached) return cached;
    const client = await connect({ email: member.email, operate: true });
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

  const prepare = async (client: Client, name: string, args: Record<string, unknown>) => {
    const answer = await call(client, name, args);
    if (answer.isError) throw new Error(`${name}: ${answer.text}`);
    return { ...answer, prepared: answer.data as unknown as Prepared };
  };

  const confirm = (client: Client, key: string) => call(client, 'confirmar', { key });

  const db = () => fixtures.db;

  const stockOf = async (productId: string) =>
    (await db().product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;
  const setStock = (productId: string, currentStock: number) =>
    db().product.update({ where: { id: productId }, data: { currentStock } });

  const auditOf = (targetId: string, event: string) =>
    db().auditLog.findMany({ where: { targetId, metadata: { path: ['event'], equals: event } } });

  const salesOf = (tenant: Tenant) => db().sale.count({ where: { organizationId: tenant.organization.id } });

  /** A product with 1 unit, cash, a seller for each person and an open shift for whoever sells. */
  const shopOf = async (tenant: Tenant): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    for (const member of [tenant.owner, tenant.admin]) {
      await db().seller.create({ data: { organizationId, userId: member.id, name: member.name } });
    }
    const shoe = await db().product.create({
      data: { organizationId, name: 'Nike Zoom', costPrice: 1_000, salePrice: 120_000, currentStock: 1 },
    });
    const cash = await db().paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } });
    await openShift(tenant, tenant.admin, tenant.store.id, 'Caja 1');
    return { shoeId: shoe.id, cash: cash.id };
  };

  const openShift = async (tenant: Tenant, member: Member, storeId: string, name: string) => {
    const organizationId = tenant.organization.id;
    const register = await db().cashRegister.create({ data: { organizationId, storeId, name } });
    return db().cashShift.create({
      data: { organizationId, cashRegisterId: register.id, openedById: member.id, base: 100_000 },
    });
  };

  /** The administrator asks for more units than there are: the sale waits for the owner. */
  const sendForApproval = async (member: Member, quantity = 3) => {
    const client = await as(member);
    const { prepared } = await prepare(client, 'preparar_venta', { items: [{ product: 'Nike Zoom', quantity }] });
    const done = await confirm(client, prepared.key);
    if (done.isError || done.data.kind !== 'approval') throw new Error(done.text);
    return done.data.pendingSaleId as string;
  };

  const listed = (answer: Answer) => answer.data.sales as { id: string; status: string }[];
  const idsOf = (answer: Answer) => listed(answer).map((sale) => sale.id);

  beforeAll(async () => {
    api = await listenFirst();
    app = createApp({ apiUrl: api.url, fetchClientMetadata: metadata.fetchClientMetadata, confirmationKeys: keys });
    api.serve(app);
    fixtures = createTenantFixtures(app);
    alpha = await fixtures.createTenant('mcp-ap-alfa');
    beta = await fixtures.createTenant('mcp-ap-beta');
    alphaShop = await shopOf(alpha);
    await shopOf(beta);

    const organizationId = alpha.organization.id;
    const store = await db().store.create({ data: { organizationId, name: 'Tienda Norte', address: 'Calle 2' } });
    const admin = await fixtures.createUser('mcp-ap-norte');
    await db().membership.create({ data: { userId: admin.id, organizationId, role: 'ADMIN', defaultStoreId: store.id } });
    await db().seller.create({ data: { organizationId, userId: admin.id, name: admin.name } });
    await openShift(alpha, admin, store.id, 'Caja Norte');
    north = { admin, storeName: store.name };
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  describe('ventas_por_aprobar', () => {
    let central: string;
    let northern: string;
    let foreign: string;

    beforeAll(async () => {
      central = await sendForApproval(alpha.admin);
      northern = await sendForApproval(north.admin, 2);
      foreign = await sendForApproval(beta.admin);
    });

    it('es de solo lectura y al propietario le muestra las que esperan en toda su organización', async () => {
      const client = await as(alpha.owner);
      const { tools } = await client.listTools();
      expect(tools.find((tool) => tool.name === 'ventas_por_aprobar')?.annotations).toMatchObject({ readOnlyHint: true });

      const answer = await call(client, 'ventas_por_aprobar');
      expect(answer.isError).toBe(false);
      expect(idsOf(answer).sort()).toEqual([central, northern].sort());
      expect(listed(answer).find((sale) => sale.id === central)).toMatchObject({
        status: 'PENDING',
        requestedBy: alpha.admin.name,
        store: alpha.store.name,
        total: 360_000,
        items: [{ product: 'Nike Zoom', quantity: 3, unitPrice: 120_000 }],
        payments: [{ method: 'Efectivo', amount: 360_000 }],
        shortages: [{ product: 'Nike Zoom', requested: 3, available: 1, missing: 2 }],
        saleNumber: null,
      });
      // The id is in the text too: it is how the owner names the sale to decide it.
      expect(answer.text).toContain(central);
      expect(answer.text).toContain('$360.000');
      expect(answer.text).not.toContain(foreign);
    });

    it('el propietario puede pedir las de una tienda', async () => {
      const answer = await call(await as(alpha.owner), 'ventas_por_aprobar', { store: 'norte' });
      expect(idsOf(answer)).toEqual([northern]);
    });

    it('el administrador solo ve las que envió, en su tienda, y no puede pedir otra', async () => {
      const client = await as(alpha.admin);
      const answer = await call(client, 'ventas_por_aprobar');
      expect(idsOf(answer)).toEqual([central]);
      expect(answer.text).toContain('no entregues');

      const other = await call(client, 'ventas_por_aprobar', { store: north.storeName });
      expect(other.isError).toBe(true);

      expect(idsOf(await call(await as(north.admin), 'ventas_por_aprobar'))).toEqual([northern]);
    });

    it('no cruza organizaciones', async () => {
      expect(idsOf(await call(await as(beta.owner), 'ventas_por_aprobar'))).toEqual([foreign]);
      expect(idsOf(await call(await as(beta.admin), 'ventas_por_aprobar'))).toEqual([foreign]);
    });
  });

  const pendingOf = (id: string) => db().pendingSale.findUniqueOrThrow({ where: { id } });
  const decide = async (member: Member, pendingSale: string, decision: 'APPROVE' | 'REJECT') =>
    prepare(await as(member), 'preparar_aprobacion', { pendingSale, decision });

  describe('preparar_aprobacion', () => {
    beforeAll(async () => {
      await setStock(alphaShop.shoeId, 1);
    });

    it('aprobar: muestra la Entrada automática sin escribir y, al confirmar, registra la venta una sola vez', async () => {
      const id = await sendForApproval(alpha.admin);
      const requested = await auditOf(id, 'sale.approval_requested');
      expect(requested[0]?.metadata).toMatchObject({ channel: 'ASSISTANT' });
      const before = await salesOf(alpha);

      const owner = await as(alpha.owner);
      const { prepared, text } = await decide(alpha.owner, id, 'APPROVE');
      expect(prepared.summary).toMatchObject({
        decision: 'APPROVE',
        pendingSaleId: id,
        requestedBy: alpha.admin.name,
        store: alpha.store.name,
        total: 360_000,
        payments: [{ method: 'Efectivo', amount: 360_000 }],
        shortages: [{ product: 'Nike Zoom', requested: 3, available: 1, missing: 2 }],
      });
      expect(text).toContain('Entrada automática por venta sin stock: 2 de Nike Zoom');
      expect(text).toContain('Todavía no se ha registrado nada');
      expect(await salesOf(alpha)).toBe(before);
      expect(await stockOf(alphaShop.shoeId)).toBe(1);
      expect((await pendingOf(id)).status).toBe('PENDING');

      const [first, second] = await Promise.all([confirm(owner, prepared.key), confirm(owner, prepared.key)]);
      expect(first.isError).toBe(false);
      expect(second).toEqual(first);
      expect(await confirm(owner, prepared.key)).toEqual(first);
      expect(first.data).toMatchObject({
        kind: 'approved',
        pendingSaleId: id,
        total: 360_000,
        paid: 360_000,
        entries: [{ product: 'Nike Zoom', units: 2 }],
      });
      expect(first.text).toContain(`Venta ${String(first.data.saleNumber)} aprobada`);
      expect(await salesOf(alpha)).toBe(before + 1);
      expect(await stockOf(alphaShop.shoeId)).toBe(0);
      expect(await pendingOf(id)).toMatchObject({ status: 'APPROVED', resolvedById: alpha.owner.id, saleId: first.data.saleId });

      const [approved] = await auditOf(id, 'sale.approval_approved');
      expect(approved).toMatchObject({
        actorUserId: alpha.owner.id,
        metadata: { channel: 'ASSISTANT', assistant: { clientId: ASSISTANT_CLIENT_ID, name: ASSISTANT_NAME } },
      });
      // #402: no row names whoever asked together with the channel of whoever approved.
      const mixed = await db().auditLog.findMany({
        where: {
          actorUserId: alpha.admin.id,
          targetId: { in: [id, String(first.data.saleId)] },
          metadata: { path: ['event'], not: 'sale.approval_requested' },
        },
      });
      expect(mixed).toEqual([]);

      // Whoever asked reads that they can deliver.
      const mine = await call(await as(alpha.admin), 'ventas_por_aprobar', { status: 'APPROVED' });
      expect(listed(mine).find((sale) => sale.id === id)).toMatchObject({ saleNumber: first.data.saleNumber });
      await setStock(alphaShop.shoeId, 1);
    });

    it('rechazar: no registra venta ni toca el stock, y queda auditado con el canal', async () => {
      const id = await sendForApproval(alpha.admin);
      const before = await salesOf(alpha);

      const { prepared, text } = await decide(alpha.owner, id, 'REJECT');
      expect(prepared.summary).toMatchObject({ decision: 'REJECT', total: 360_000 });
      expect(text).toContain('rechazar');
      expect((await pendingOf(id)).status).toBe('PENDING');

      const owner = await as(alpha.owner);
      const done = await confirm(owner, prepared.key);
      expect(done.data).toMatchObject({ kind: 'rejected', pendingSaleId: id });
      expect(done.text).toContain('rechazada');
      expect(await confirm(owner, prepared.key)).toEqual(done);
      expect((await pendingOf(id)).status).toBe('REJECTED');
      expect(await salesOf(alpha)).toBe(before);
      expect(await stockOf(alphaShop.shoeId)).toBe(1);
      expect((await auditOf(id, 'sale.approval_rejected'))[0]?.metadata).toMatchObject({ channel: 'ASSISTANT' });
    });

    it('el administrador no puede aprobar ni rechazar, tampoco la suya ni con una clave del propietario', async () => {
      const id = await sendForApproval(alpha.admin);
      const admin = await as(alpha.admin);
      for (const decision of ['APPROVE', 'REJECT']) {
        const answer = await call(admin, 'preparar_aprobacion', { pendingSale: id, decision });
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('Solo el propietario decide');
      }
      const { prepared } = await decide(alpha.owner, id, 'APPROVE');
      const stolen = await confirm(admin, prepared.key);
      expect(stolen.isError).toBe(true);
      expect(stolen.text).toContain('otra persona');
      expect((await pendingOf(id)).status).toBe('PENDING');
    });

    it('quien dejó de ser propietario no confirma lo que preparó', async () => {
      const organizationId = alpha.organization.id;
      const second = await fixtures.createUser('mcp-ap-socio');
      await db().membership.create({ data: { userId: second.id, organizationId, role: 'OWNER' } });
      const id = await sendForApproval(alpha.admin);
      const { prepared } = await decide(second, id, 'APPROVE');
      await db().membership.updateMany({
        where: { userId: second.id, organizationId },
        data: { role: 'ADMIN', defaultStoreId: alpha.store.id },
      });

      const answer = await confirm(await as(second), prepared.key);
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('Solo el propietario decide');
      expect((await pendingOf(id)).status).toBe('PENDING');
    });

    it('con permiso Consultar ni prepara ni confirma', async () => {
      const id = await sendForApproval(alpha.admin);
      const { prepared } = await decide(alpha.owner, id, 'APPROVE');
      const consultar = await connect({ email: alpha.owner.email, operate: false, clientId: SECOND_ASSISTANT_CLIENT_ID });
      for (const [name, args] of [
        ['preparar_aprobacion', { pendingSale: id, decision: 'APPROVE' }],
        ['confirmar', { key: prepared.key }],
      ] as const) {
        const answer = await call(consultar, name, args);
        expect(answer.isError, name).toBe(true);
        expect(answer.text, name).toContain('Con el permiso Consultar');
      }
      // It still reads them.
      expect(idsOf(await call(consultar, 'ventas_por_aprobar'))).toContain(id);
      expect((await pendingOf(id)).status).toBe('PENDING');
    });

    it('el propietario de otra organización no la ve ni la decide', async () => {
      const id = await sendForApproval(alpha.admin);
      const foreign = await as(beta.owner);
      for (const decision of ['APPROVE', 'REJECT']) {
        const answer = await call(foreign, 'preparar_aprobacion', { pendingSale: id, decision });
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('Venta pendiente no encontrada');
      }
      const { prepared } = await decide(alpha.owner, id, 'REJECT');
      expect((await confirm(foreign, prepared.key)).isError).toBe(true);
      expect((await pendingOf(id)).status).toBe('PENDING');
    });

    it('la clave vencida no decide nada', async () => {
      const id = await sendForApproval(alpha.admin);
      const { prepared } = await decide(alpha.owner, id, 'APPROVE');
      clock.offset = ELEVEN_MINUTES;
      try {
        const answer = await confirm(await as(alpha.owner), prepared.key);
        expect(answer.text).toContain('La vista previa venció');
      } finally {
        clock.offset = 0;
      }
      expect((await pendingOf(id)).status).toBe('PENDING');
    });

    it('si el stock cambió desde la vista previa no aprueba y pide preparar de nuevo', async () => {
      const id = await sendForApproval(alpha.admin);
      const { prepared } = await decide(alpha.owner, id, 'APPROVE');
      const before = await salesOf(alpha);
      await setStock(alphaShop.shoeId, 0);
      try {
        const answer = await confirm(await as(alpha.owner), prepared.key);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('El stock de Nike Zoom cambió desde la vista previa');
        expect((await pendingOf(id)).status).toBe('PENDING');
        expect(await salesOf(alpha)).toBe(before);
        expect(await stockOf(alphaShop.shoeId)).toBe(0);
      } finally {
        await setStock(alphaShop.shoeId, 1);
      }
    });

    it('una ya decidida no se vuelve a decidir', async () => {
      const id = await sendForApproval(alpha.admin);
      const approve = await decide(alpha.owner, id, 'APPROVE');
      const reject = await decide(alpha.owner, id, 'REJECT');
      const owner = await as(alpha.owner);
      expect((await confirm(owner, reject.prepared.key)).isError).toBe(false);

      const late = await confirm(owner, approve.prepared.key);
      expect(late.isError).toBe(true);
      expect(late.text).toContain('ya fue rechazada');
      const again = await call(owner, 'preparar_aprobacion', { pendingSale: id, decision: 'APPROVE' });
      expect(again.text).toContain('ya fue rechazada');
    });

    // Last: a shift in closing cannot be reopened.
    it('con el turno de quien la pidió en cierre no aprueba, pero sí deja rechazar', async () => {
      const id = await sendForApproval(north.admin);
      const { shiftId } = await pendingOf(id);
      await db().cashShift.update({
        where: { id: shiftId },
        data: { status: 'CLOSING', countedCash: 100_000, expectedCash: 100_000, difference: 0 },
      });
      const owner = await as(alpha.owner);
      const answer = await call(owner, 'preparar_aprobacion', { pendingSale: id, decision: 'APPROVE' });
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('en cierre');
      const reject = await decide(alpha.owner, id, 'REJECT');
      expect((await confirm(owner, reject.prepared.key)).isError).toBe(false);
    });
  });

  /** The five points of the review of #378. */
  describe('ajustes de la revisión de #378', () => {
    /**
     * Runs `work` while another transaction holds what `lock` took, and returns
     * `release` to commit it. Releases by itself so a failing test does not hang.
     */
    const whileLocked = async <T>(
      lock: (tx: Prisma.TransactionClient) => Promise<unknown>,
      work: (release: () => void) => Promise<T>,
    ): Promise<T> => {
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => (release = resolve));
      let locked: () => void = () => undefined;
      const ready = new Promise<void>((resolve) => (locked = resolve));
      const safety = setTimeout(() => release(), 15_000);
      const holder = db().$transaction(
        async (tx) => {
          await lock(tx);
          locked();
          await released;
        },
        { timeout: 30_000 },
      );
      try {
        await ready;
        return await work(release);
      } finally {
        clearTimeout(safety);
        release();
        await holder;
      }
    };

    /** Resolves once some query of the API waits for a lock. */
    const untilBlocked = async () => {
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const [row] = await db().$queryRaw<{ waiting: bigint }[]>`
          SELECT count(*) AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (row && row.waiting > 0n) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('nada quedó esperando el bloqueo');
    };

    it('1. una clave vencida no devuelve la respuesta de otra escritura que usó su mismo UUID', async () => {
      const client = await as(alpha.admin);
      const { prepared } = await prepare(client, 'preparar_ingreso', { amount: 1_000, reason: 'Por el asistente' });
      const uuid = keys.read(prepared.key)?.key ?? '';
      const shift = await db().cashShift.findFirstOrThrow({ where: { openedById: alpha.admin.id, status: 'OPEN' } });
      const rest = await request(app)
        .post(`/api/v1/shifts/${shift.id}/movements`)
        .set({ ...APP_HEADERS, cookie: await signIn(app, alpha.admin.email), 'idempotency-key': uuid })
        .send({ type: 'DEPOSIT', amount: 7_000, reason: 'Por REST' });
      expect(rest.status).toBe(201);

      clock.offset = ELEVEN_MINUTES;
      try {
        const answer = await confirm(client, prepared.key);
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('La vista previa venció');
      } finally {
        clock.offset = 0;
      }
      expect(await db().cashMovement.count({ where: { reason: 'Por el asistente' } })).toBe(0);
    });

    it('2. un precio por encima del de lista queda auditado', async () => {
      const owner = await as(alpha.owner);
      await openShift(alpha, alpha.owner, alpha.store.id, 'Caja del propietario');
      const { prepared, text } = await prepare(owner, 'preparar_venta', {
        items: [{ product: 'Nike Zoom', quantity: 1, unitPrice: 130_000 }],
      });
      expect(text).toContain('el cambio queda en la auditoría');
      const done = await confirm(owner, prepared.key);
      expect(done.isError).toBe(false);
      const saleId = done.data.saleId as string;

      const raised = await auditOf(saleId, 'sale.price_raised');
      expect(raised).toHaveLength(1);
      expect(raised[0]).toMatchObject({
        actorUserId: alpha.owner.id,
        metadata: { channel: 'ASSISTANT' },
        newValues: {
          saleNumber: done.data.saleNumber,
          items: [{ productId: alphaShop.shoeId, quantity: 1, listPrice: 120_000, unitPrice: 130_000 }],
        },
      });
      expect(await auditOf(saleId, 'sale.discount_applied')).toHaveLength(0);
      await setStock(alphaShop.shoeId, 1);
    });

    it('4. la constancia de la Entrada automática dice lo registrado, no lo de la vista previa', async () => {
      await setStock(alphaShop.shoeId, 1);
      const owner = await as(alpha.owner);
      const { prepared, text } = await prepare(owner, 'preparar_venta', { items: [{ product: 'Nike Zoom', quantity: 3 }] });
      expect(text).toContain('2 de Nike Zoom');

      // The last unit leaves between the check of the confirmation and the record.
      const done = await whileLocked(
        (tx) => tx.product.update({ where: { id: alphaShop.shoeId }, data: { currentStock: 0 } }),
        async (release) => {
          const answer = confirm(owner, prepared.key);
          await untilBlocked();
          release();
          return answer;
        },
      );
      expect(done.isError).toBe(false);
      expect(done.data).toMatchObject({ entries: [{ product: 'Nike Zoom', units: 3 }] });
      expect(done.text).toContain('3 de Nike Zoom');
      await setStock(alphaShop.shoeId, 1);
    });

    it('5. una vista previa que encuentra los datos bloqueados se rinde pronto y lo dice', async () => {
      const client = await as(alpha.admin);
      const shift = await db().cashShift.findFirstOrThrow({ where: { openedById: alpha.admin.id, status: 'OPEN' } });
      const { answer, waited } = await whileLocked(
        (tx) => tx.$queryRaw`SELECT id::text FROM cash_shifts WHERE id = ${shift.id}::uuid FOR UPDATE`,
        async () => {
          const started = Date.now();
          const answer = await call(client, 'preparar_ingreso', { amount: 1_000, reason: 'Bloqueado' });
          return { answer, waited: Date.now() - started };
        },
      );
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('Intenta de nuevo');
      expect(waited).toBeLessThan(4_500);
    });
  });
});
