import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const EXPENSES = '/api/v1/expenses';
const CATEGORIES = '/api/v1/expense-categories';

interface Books {
  rent: string;
  ads: string;
  retired: string;
  cash: string;
  transfer: string;
  credit: string;
  closedMethod: string;
}

describe('gastos por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let alphaBooks: Books;
  let betaBooks: Books;
  const today = businessDayKey(new Date());

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { body, key = randomUUID(), query }: { body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const record = (body: object, cookie = owner, key?: string) =>
    send('post', EXPENSES, cookie, key ? { body, key } : { body });
  const list = (query: object = {}, cookie = owner) => send('get', EXPENSES, cookie, { query, key: null });
  const expense = (books: Books, extra: object = {}) => ({
    expenseDate: today,
    categoryId: books.rent,
    amount: 1_200_000.5,
    paymentMethodId: books.transfer,
    ...extra,
  });
  const countOf = (tenant: Tenant) => db.expense.count({ where: { organizationId: tenant.organization.id } });

  const booksFor = async (tenant: Tenant): Promise<Books> => {
    const organizationId = tenant.organization.id;
    const category = async (name: string, isActive = true) =>
      (await db.expenseCategory.create({ data: { organizationId, name, isActive } })).id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT', isActive = true) =>
      (await db.paymentMethod.create({ data: { organizationId, name, type, isActive } })).id;
    return {
      rent: await category('Arriendo'),
      ads: await category('Publicidad'),
      retired: await category('Fotocopias', false),
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      closedMethod: await method('Cheque viejo', 'CASH', false),
    };
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    alphaBooks = await booksFor(alpha);
    betaBooks = await booksFor(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('POST /expenses', () => {
    it('registra el gasto de la tienda sin caja ni turno abierto y lo devuelve con sus nombres', async () => {
      const res = await record(expense(alphaBooks, { storeId: alpha.store.id, notes: '  Arriendo de diciembre  ' }));

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        expenseDate: today,
        amount: 1_200_000.5,
        category: { id: alphaBooks.rent, name: 'Arriendo' },
        paymentMethod: { id: alphaBooks.transfer, name: 'Transferencia', type: 'TRANSFER' },
        store: { id: alpha.store.id, name: alpha.store.name },
        notes: 'Arriendo de diciembre',
        createdBy: { id: alpha.owner.id, name: alpha.owner.name },
        createdAt: expect.any(String),
      });
      expect(await db.cashShift.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
    });

    it('sin tienda es de todo el negocio, y sin fecha es de hoy en Colombia', async () => {
      const res = await record({ categoryId: alphaBooks.ads, amount: 50_000, paymentMethodId: alphaBooks.cash });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ expenseDate: today, store: null, notes: null, amount: 50_000 });
    });

    it('acepta una fecha pasada', async () => {
      const saturday = addDaysToBusinessDay(today, -2);

      const res = await record(expense(alphaBooks, { expenseDate: saturday }));

      expect(res.status).toBe(201);
      expect(res.body.expenseDate).toBe(saturday);
    });

    it('queda en la Auditoría con quién, qué y cuánto', async () => {
      const res = await record(expense(alphaBooks, { amount: 80_000, storeId: alpha.store.id }));

      const row = await db.auditLog.findFirstOrThrow({ where: { targetType: 'expense', targetId: res.body.id } });
      expect(row).toMatchObject({
        actorUserId: alpha.owner.id,
        organizationId: alpha.organization.id,
        storeId: alpha.store.id,
        action: 'CREATE',
        metadata: { event: 'expense.created', channel: 'APP' },
        newValues: {
          expenseDate: today,
          amount: 80_000,
          category: 'Arriendo',
          paymentMethod: 'Transferencia',
          store: alpha.store.name,
          notes: null,
        },
      });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'expense.created' }, key: null });
      expect(audit.body.data[0]).toMatchObject({
        eventLabel: 'Gasto registrado',
        description: expect.stringMatching(
          new RegExp(`^Arriendo por \\$\\s80\\.000 · ${today} · Transferencia · ${alpha.store.name}$`),
        ),
      });
    });

    it.each([
      ['un monto de cero', { amount: 0 }],
      ['un monto negativo', { amount: -100 }],
      ['más de dos decimales', { amount: 10.005 }],
      ['una fecha que no es un día', { expenseDate: '19-12-2026' }],
      ['un campo que no existe', { shiftId: randomUUID() }],
    ])('con %s responde 422 y no registra nada', async (_case, extra) => {
      const before = await countOf(alpha);

      const res = await record(expense(alphaBooks, extra));

      expect(res.status).toBe(422);
      expect(await countOf(alpha)).toBe(before);
    });

    it('rechaza una fecha futura en hora de Colombia', async () => {
      const before = await countOf(alpha);

      const res = await record(expense(alphaBooks, { expenseDate: addDaysToBusinessDay(today, 1) }));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('La fecha del gasto no puede ser futura');
      expect(await countOf(alpha)).toBe(before);
    });

    it.each([
      ['un medio de tipo crédito', () => ({ paymentMethodId: alphaBooks.credit }), 'Un gasto no se paga a crédito'],
      ['un medio inactivo', () => ({ paymentMethodId: alphaBooks.closedMethod }), 'El medio de pago no existe o está inactivo'],
      ['un medio de otra organización', () => ({ paymentMethodId: betaBooks.cash }), 'El medio de pago no existe o está inactivo'],
      ['una categoría inactiva', () => ({ categoryId: alphaBooks.retired }), 'La categoría de gasto no existe o está inactiva'],
      ['una categoría de otra organización', () => ({ categoryId: betaBooks.rent }), 'La categoría de gasto no existe o está inactiva'],
      ['una tienda de otra organización', () => ({ storeId: beta.store.id }), 'La tienda no existe'],
    ])('rechaza %s con su mensaje y no registra nada', async (_case, extra, message) => {
      const before = await countOf(alpha);

      const res = await record(expense(alphaBooks, extra()));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(message);
      expect(await countOf(alpha)).toBe(before);
    });

    it('repetir la misma Idempotency-Key no duplica el gasto, aunque lleguen a la vez', async () => {
      const key = randomUUID();
      const before = await countOf(alpha);

      const [first, second] = await Promise.all([
        record(expense(alphaBooks), owner, key),
        record(expense(alphaBooks), owner, key),
      ]);
      const again = await record(expense(alphaBooks), owner, key);

      expect([first?.status, second?.status, again.status]).toEqual([201, 201, 201]);
      expect(second?.body).toEqual(first?.body);
      expect(again.body).toEqual(first?.body);
      expect(await countOf(alpha)).toBe(before + 1);
    });

    it('sin Idempotency-Key es 422', async () => {
      const res = await send('post', EXPENSES, owner, { body: expense(alphaBooks), key: null });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
    });
  });

  describe('GET /expenses', () => {
    it('lista los gastos de un día con su total, del más reciente al más antiguo', async () => {
      const day = addDaysToBusinessDay(today, -30);
      const first = await record(expense(betaBooks, { expenseDate: day, amount: 10_000 }), betaOwner);
      const second = await record(expense(betaBooks, { expenseDate: day, amount: 2_500.25, categoryId: betaBooks.ads }), betaOwner);
      await record(expense(betaBooks, { expenseDate: addDaysToBusinessDay(day, 1), amount: 999 }), betaOwner);

      const res = await list({ from: day, to: day }, betaOwner);

      expect(res.status).toBe(200);
      expect(res.body.data.map((row: { id: string }) => row.id)).toEqual([second.body.id, first.body.id]);
      expect(res.body.summary).toEqual({ count: 2, total: 12_500.25 });
      expect(res.body.pageInfo).toEqual({ nextCursor: null });
    });

    it('filtra por categoría y por tienda, y el total es el de lo filtrado', async () => {
      const day = addDaysToBusinessDay(today, -40);
      const inStore = await record(expense(betaBooks, { expenseDate: day, amount: 300, storeId: beta.store.id }), betaOwner);
      await record(expense(betaBooks, { expenseDate: day, amount: 700 }), betaOwner);
      const ads = await record(expense(betaBooks, { expenseDate: day, amount: 50, categoryId: betaBooks.ads }), betaOwner);

      const byStore = await list({ from: day, to: day, storeId: beta.store.id }, betaOwner);
      const byCategory = await list({ from: day, to: day, categoryId: betaBooks.ads }, betaOwner);

      expect(byStore.body.data.map((row: { id: string }) => row.id)).toEqual([inStore.body.id]);
      expect(byStore.body.summary).toEqual({ count: 1, total: 300 });
      expect(byCategory.body.data.map((row: { id: string }) => row.id)).toEqual([ads.body.id]);
      expect(byCategory.body.summary).toEqual({ count: 1, total: 50 });
    });

    it('pagina con el cursor sin repetir ni saltar gastos, y el total es el de todas las páginas', async () => {
      const day = addDaysToBusinessDay(today, -50);
      const ids: string[] = [];
      for (const amount of [1, 2, 3]) ids.unshift((await record(expense(betaBooks, { expenseDate: day, amount }), betaOwner)).body.id);

      const first = await list({ from: day, to: day, limit: 2 }, betaOwner);
      const second = await list({ from: day, to: day, limit: 2, cursor: first.body.pageInfo.nextCursor }, betaOwner);

      expect([...first.body.data, ...second.body.data].map((row: { id: string }) => row.id)).toEqual(ids);
      expect(second.body.pageInfo.nextCursor).toBeNull();
      expect(first.body.summary).toEqual({ count: 3, total: 6 });
    });

    it('no muestra los gastos borrados ni los de otra organización', async () => {
      const day = addDaysToBusinessDay(today, -60);
      const kept = await record(expense(alphaBooks, { expenseDate: day, amount: 100 }));
      const gone = await record(expense(alphaBooks, { expenseDate: day, amount: 200 }));
      await record(expense(betaBooks, { expenseDate: day, amount: 400 }), betaOwner);
      await db.expense.update({ where: { id: gone.body.id }, data: { isDeleted: true, deletedAt: new Date() } });

      const res = await list({ from: day, to: day });

      expect(res.body.data.map((row: { id: string }) => row.id)).toEqual([kept.body.id]);
      expect(res.body.summary).toEqual({ count: 1, total: 100 });
    });

    it('un cursor que no es de esta lista es 422', async () => {
      const res = await list({ cursor: 'no-es-un-cursor' });

      expect(res.status).toBe(422);
    });
  });

  describe('GET /expense-categories', () => {
    it('lista las activas por nombre; con status=all también las inactivas; nunca las de otra organización', async () => {
      const active = await send('get', CATEGORIES, owner, { key: null });
      const all = await send('get', CATEGORIES, owner, { key: null, query: { status: 'all' } });

      expect(active.status).toBe(200);
      expect(active.body.data).toEqual([
        { id: alphaBooks.rent, name: 'Arriendo', isActive: true },
        { id: alphaBooks.ads, name: 'Publicidad', isActive: true },
      ]);
      expect(all.body.data.map((row: { id: string }) => row.id)).toEqual([alphaBooks.rent, alphaBooks.retired, alphaBooks.ads]);
    });
  });

  it('el administrador no ve, no registra ni lista categorías: 403 y nada cambia', async () => {
    const before = await countOf(alpha);

    const results = [
      await record(expense(alphaBooks), admin),
      await list({}, admin),
      await send('get', CATEGORIES, admin, { key: null }),
    ];

    expect(results.map((res) => res.status)).toEqual([403, 403, 403]);
    expect(await countOf(alpha)).toBe(before);
  });

  it('@pos/api-client registra un gasto y lo lee en la lista de hoy', async () => {
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const created = await unwrap(
        api.POST('/api/v1/expenses', {
          params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
          body: { categoryId: betaBooks.rent, amount: 75_000, paymentMethodId: betaBooks.cash },
        }),
      );
      const page = await unwrap(api.GET('/api/v1/expenses', { params: { query: { from: today, to: today } } }));

      expect(page.data.map((row) => row.id)).toContain(created.id);
      expect(page.summary.total).toBeGreaterThanOrEqual(75_000);
    } finally {
      await server.close();
    }
  });
});
