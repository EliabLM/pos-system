import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Prisma } from '@pos/core/prisma/client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const AUDIT = '/api/v1/audit-logs';

describe('auditoría por HTTP (#358)', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const read = async (query: Record<string, string | number> = {}, cookie = owner) => {
    const res = await request(app).get(AUDIT).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', AUDIT);
    return res;
  };

  const record = async (
    event: string,
    data: Partial<Prisma.AuditLogUncheckedCreateInput> = {},
    metadata: Prisma.InputJsonObject = {},
    tenant = alpha,
  ) =>
    (
      await db.auditLog.create({
        data: {
          organizationId: tenant.organization.id,
          actorUserId: tenant.owner.id,
          action: 'UPDATE',
          ...data,
          metadata: { event, ...metadata },
        },
        select: { id: true },
      })
    ).id;

  const entryOf = async (id: string, query: Record<string, string> = {}) => {
    const res = await read({ limit: 100, ...query });
    expect(res.status).toBe(200);
    const entry = (res.body.data as { id: string }[]).find((item) => item.id === id);
    expect(entry, 'la entrada está en la auditoría').toBeDefined();
    return entry;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('cada entrada', () => {
    it('trae quién, qué, cuándo y la descripción legible', async () => {
      const product = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Tenis blanco', costPrice: 1000, salePrice: 2000 },
        select: { id: true },
      });
      const id = await record('stock.adjusted', {
        targetType: 'product',
        targetId: product.id,
        oldValues: { stock: 4 },
        newValues: { stock: 7, reason: 'Llegó sin compra' },
        createdAt: new Date('2026-03-10T15:00:00.000Z'),
      });

      expect(await entryOf(id)).toEqual({
        id,
        createdAt: '2026-03-10T15:00:00.000Z',
        event: 'stock.adjusted',
        eventLabel: 'Ajuste de stock',
        theme: 'INVENTORY',
        themeLabel: 'Inventario',
        description: 'Tenis blanco: 4 → 7 · Llegó sin compra',
        user: { id: alpha.owner.id, name: alpha.owner.name },
        channel: null,
        assistant: null,
      });
    });

    it('lo hecho por un asistente sale con canal Asistente, su nombre y el dominio de su clientId', async () => {
      const id = await record(
        'assistant.shift_opened',
        { newValues: { cashRegister: 'Caja principal', base: 50000 } },
        { channel: 'ASSISTANT', assistant: { clientId: 'https://claude.ai/oauth/client.json', name: 'Claude' } },
      );

      expect(await entryOf(id)).toMatchObject({
        channel: 'ASSISTANT',
        assistant: { name: 'Claude', domain: 'claude.ai' },
        description: expect.stringMatching(/^Caja principal · base \$\s50\.000$/),
      });
    });

    it('un asistente sin nombre ni clientId legible sale como «Asistente» y sin dominio', async () => {
      const id = await record('sale.approval_rejected', {}, { channel: 'ASSISTANT', assistant: { clientId: 'x', name: null } });

      expect(await entryOf(id)).toMatchObject({ assistant: { name: 'Asistente', domain: null } });
    });

    it('un código que no se conoce se lee «Hizo un cambio»', async () => {
      const id = await record('gift_card.redeemed', { newValues: { amount: 10 } });

      expect(await entryOf(id)).toMatchObject({
        event: null,
        eventLabel: 'Hizo un cambio',
        theme: null,
        themeLabel: null,
        description: '',
      });
    });

    it('lo escrito en el mismo instante sale en el orden real en que se escribió', async () => {
      const at = new Date('2031-05-05T15:00:00.000Z');
      const first = await record('sale.created', { createdAt: at, newValues: { saleNumber: 'A-1', total: 1 } });
      const second = await record('sale.discount_applied', { createdAt: at });
      const [a, b] = await Promise.all([
        db.auditLog.findUniqueOrThrow({ where: { id: first } }),
        db.auditLog.findUniqueOrThrow({ where: { id: second } }),
      ]);
      expect(Number(b.sequence)).toBeGreaterThan(Number(a.sequence));

      const res = await read({ from: '2031-05-05', to: '2031-05-05' });
      expect(res.body.data.map((entry: { id: string }) => entry.id)).toEqual([second, first]);
    });

    it('lo que se hace con la sesión de la app queda con canal app', async () => {
      const res = await read({ event: 'auth.login', userId: alpha.owner.id });
      expect(res.body.data[0]).toMatchObject({ channel: 'APP', eventLabel: 'Inicio de sesión', description: '' });

      const product = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Gorra', costPrice: 1000, salePrice: 2000, currentStock: 1 },
        select: { id: true },
      });
      const write = await request(app)
        .patch(`/api/v1/products/${product.id}`)
        .set({ cookie: owner })
        .send({ salePrice: 2500 });
      expect(write.status).toBe(200);
      const prices = await read({ event: 'product.updated' });
      expect(prices.body.data[0]).toMatchObject({
        channel: 'APP',
        assistant: null,
        description: expect.stringMatching(/^Gorra: precio de venta \$\s2\.000 → \$\s2\.500$/),
      });
    });
  });

  describe('filtros y paginación', () => {
    let older: string;
    let lateAtNight: string;
    let newer: string;

    beforeAll(async () => {
      older = await record('sale.cancelled', { createdAt: new Date('2025-01-10T12:00:00.000Z') });
      lateAtNight = await record('purchase.received', {
        actorUserId: alpha.admin.id,
        createdAt: new Date('2025-01-12T04:30:00.000Z'),
      });
      newer = await record('sale.cancelled', { createdAt: new Date('2025-01-12T12:00:00.000Z') });
    });

    const idsOf = async (query: Record<string, string>) => {
      const res = await read({ limit: 100, ...query });
      expect(res.status).toBe(200);
      return (res.body.data as { id: string }[]).map((entry) => entry.id);
    };
    const january = { from: '2025-01-01', to: '2025-01-31' };

    it('del más reciente al más antiguo, por fecha de Colombia con los dos días incluidos', async () => {
      expect(await idsOf(january)).toEqual([newer, lateAtNight, older]);
      expect(await idsOf({ from: '2025-01-11', to: '2025-01-11' })).toEqual([lateAtNight]);
      expect(await idsOf({ to: '2025-01-10' })).toEqual([older]);
    });

    it('por acción', async () => {
      expect(await idsOf({ ...january, event: 'sale.cancelled' })).toEqual([newer, older]);
    });

    it('por persona', async () => {
      expect(await idsOf({ ...january, userId: alpha.admin.id })).toEqual([lateAtNight]);
    });

    it('de a páginas con cursor, sin repetir ni saltar', async () => {
      const first = await read({ ...january, limit: 2 });
      expect(first.body.data.map((entry: { id: string }) => entry.id)).toEqual([newer, lateAtNight]);

      const second = await read({ ...january, limit: 2, cursor: first.body.pageInfo.nextCursor });
      expect(second.body.data.map((entry: { id: string }) => entry.id)).toEqual([older]);
      expect(second.body.pageInfo.nextCursor).toBeNull();
    });

    it('422 con un filtro o un cursor inválido', async () => {
      for (const query of [{ event: 'sale.deleted' }, { userId: 'yo' }, { from: '10/01/2025' }, { cursor: 'otro' }]) {
        expect((await read(query)).status).toBe(422);
      }
    });
  });

  describe('permisos', () => {
    it('401 sin sesión y 403 para el administrador', async () => {
      expect((await read({}, '')).status).toBe(401);
      const res = await read({}, admin);
      expect(res.status).toBe(403);
      expect(res.body.type).toBe('urn:pos-agil:problem:forbidden');
    });

    it('cada organización ve solo la suya, con filtros y cursores ajenos incluidos', async () => {
      const id = await record('sale.cancelled', { createdAt: new Date('2024-05-05T12:00:00.000Z') });
      const foreign = await record('sale.cancelled', { createdAt: new Date('2024-05-05T12:00:00.000Z') }, {}, beta);
      const may = { from: '2024-05-05', to: '2024-05-05' };

      const mine = await read(may);
      expect(mine.body.data.map((entry: { id: string }) => entry.id)).toEqual([id]);
      const theirs = await read(may, betaOwner);
      expect(theirs.body.data.map((entry: { id: string }) => entry.id)).toEqual([foreign]);
      expect((await read({ userId: beta.owner.id })).body.data).toEqual([]);

      const page = await read({ limit: 1 }, betaOwner);
      expect((await read({ cursor: page.body.pageInfo.nextCursor })).status).toBe(422);
    });

    it('no nombra a una persona ni a un producto de otra organización', async () => {
      const foreignProduct = await db.product.create({
        data: { organizationId: beta.organization.id, name: 'Secreto de beta', costPrice: 1, salePrice: 2 },
        select: { id: true },
      });
      const id = await record('stock.adjusted', {
        targetType: 'product',
        targetId: foreignProduct.id,
        oldValues: { stock: 1 },
        newValues: { stock: 2 },
      });

      expect(await entryOf(id)).toMatchObject({ description: '—: 1 → 2' });
    });
  });
});
