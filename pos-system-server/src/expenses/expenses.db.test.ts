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
    assertMatchesContract(contract, res, method, path.replace(/\/expenses\/[^/]+$/, '/expenses/{id}'));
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

    it('guarda un monto de miles de millones con sus dos decimales', async () => {
      const res = await record(expense(alphaBooks, { amount: 9_000_000_000.12 }));

      expect(res.status).toBe(201);
      expect(res.body.amount).toBe(9_000_000_000.12);
      expect((await db.expense.findUniqueOrThrow({ where: { id: res.body.id } })).amount.toNumber()).toBe(9_000_000_000.12);
    });

    it('rechaza 10,123 por tener más de dos decimales', async () => {
      const before = await countOf(alpha);

      const res = await record(expense(alphaBooks, { amount: 10.123 }));

      expect(res.status).toBe(422);
      expect(JSON.stringify(res.body)).toContain('El monto admite como mucho dos decimales');
      expect(await countOf(alpha)).toBe(before);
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
          categoryId: alphaBooks.rent,
          paymentMethodId: alphaBooks.transfer,
          storeId: alpha.store.id,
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

    it('storeId=none trae solo los de todo el negocio, y se combina con fechas y categoría', async () => {
      const day = addDaysToBusinessDay(today, -70);
      await record(expense(betaBooks, { expenseDate: day, amount: 300, storeId: beta.store.id }), betaOwner);
      const general = await record(expense(betaBooks, { expenseDate: day, amount: 700 }), betaOwner);
      const generalAds = await record(expense(betaBooks, { expenseDate: day, amount: 50, categoryId: betaBooks.ads }), betaOwner);
      await record(expense(betaBooks, { expenseDate: addDaysToBusinessDay(day, -1), amount: 5 }), betaOwner);

      const none = await list({ from: day, to: day, storeId: 'none' }, betaOwner);
      const noneAds = await list({ from: day, to: day, storeId: 'none', categoryId: betaBooks.ads }, betaOwner);

      expect(none.status).toBe(200);
      expect(none.body.data.map((row: { id: string }) => row.id)).toEqual([generalAds.body.id, general.body.id]);
      expect(none.body.data.every((row: { store: unknown }) => row.store === null)).toBe(true);
      expect(none.body.summary).toEqual({ count: 2, total: 750 });
      expect(noneAds.body.summary).toEqual({ count: 1, total: 50 });
    });

    it('una categoría desactivada sigue filtrando sus gastos viejos', async () => {
      const day = addDaysToBusinessDay(today, -75);
      const old = await record(expense(betaBooks, { expenseDate: day, amount: 80 }), betaOwner);
      await db.expense.update({ where: { id: old.body.id }, data: { categoryId: betaBooks.retired } });

      const res = await list({ from: day, to: day, categoryId: betaBooks.retired }, betaOwner);

      expect(res.body.data.map((row: { id: string }) => row.id)).toEqual([old.body.id]);
      expect(res.body.summary).toEqual({ count: 1, total: 80 });
    });

    it('con la categoría o la tienda de otra organización no trae nada', async () => {
      const day = addDaysToBusinessDay(today, -80);
      await record(expense(alphaBooks, { expenseDate: day, amount: 11 }));
      await record(expense(betaBooks, { expenseDate: day, amount: 22, storeId: beta.store.id }), betaOwner);

      const byCategory = await list({ from: day, to: day, categoryId: betaBooks.rent });
      const byStore = await list({ from: day, to: day, storeId: beta.store.id });

      expect(byCategory.body.data).toEqual([]);
      expect(byCategory.body.summary).toEqual({ count: 0, total: 0 });
      expect(byStore.body.data).toEqual([]);
      expect(byStore.body.summary).toEqual({ count: 0, total: 0 });
    });

    it('una fecha inicial posterior a la final es 422, y un storeId que no es uuid ni none también', async () => {
      const inverted = await list({ from: today, to: addDaysToBusinessDay(today, -1) });
      const bad = await list({ storeId: 'todas' });

      expect(inverted.status).toBe(422);
      expect(bad.status).toBe(422);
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

  describe('PATCH /expenses/{id}', () => {
    const patch = (id: string, body: object, cookie = owner) => send('patch', `${EXPENSES}/${id}`, cookie, { body, key: null });
    const audits = (id: string, event: string) =>
      db.auditLog.findMany({ where: { targetId: id, metadata: { path: ['event'], equals: event } } });
    const stored = (id: string) => db.expense.findUniqueOrThrow({ where: { id } });

    it('cambia monto, fecha, categoría, medio, tienda y nota, y devuelve el gasto como quedó', async () => {
      const created = await record(expense(alphaBooks, { notes: 'Mal anotado' }));
      const saturday = addDaysToBusinessDay(today, -2);

      const res = await patch(created.body.id, {
        amount: 90_000,
        expenseDate: saturday,
        categoryId: alphaBooks.ads,
        paymentMethodId: alphaBooks.cash,
        storeId: alpha.store.id,
        notes: '  Publicidad de diciembre ',
      });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ...created.body,
        amount: 90_000,
        expenseDate: saturday,
        category: { id: alphaBooks.ads, name: 'Publicidad' },
        paymentMethod: { id: alphaBooks.cash, name: 'Efectivo', type: 'CASH' },
        store: { id: alpha.store.id, name: alpha.store.name },
        notes: 'Publicidad de diciembre',
      });
      expect((await stored(created.body.id)).amount.toNumber()).toBe(90_000);
    });

    it('lo que no se envía se queda, y storeId y notes en null los vacían', async () => {
      const created = await record(expense(alphaBooks, { storeId: alpha.store.id, notes: 'Con tienda' }));

      const amountOnly = await patch(created.body.id, { amount: 10 });
      const cleared = await patch(created.body.id, { storeId: null, notes: null });

      expect(amountOnly.body).toEqual({ ...created.body, amount: 10 });
      expect(cleared.body).toEqual({ ...created.body, amount: 10, store: null, notes: null });
    });

    it('queda en la Auditoría solo con lo que cambió, antes y después, en la misma transacción', async () => {
      const created = await record(expense(alphaBooks, { amount: 80_000, storeId: alpha.store.id }));

      await patch(created.body.id, { amount: 95_000.5, categoryId: alphaBooks.ads, storeId: null });

      const [row, ...others] = await audits(created.body.id, 'expense.updated');
      expect(others).toEqual([]);
      expect(row).toMatchObject({
        actorUserId: alpha.owner.id,
        organizationId: alpha.organization.id,
        action: 'UPDATE',
        targetType: 'expense',
        metadata: { event: 'expense.updated', channel: 'APP' },
        oldValues: { amount: 80_000, categoryId: alphaBooks.rent, storeId: alpha.store.id },
        newValues: { amount: 95_000.5, categoryId: alphaBooks.ads, storeId: null },
      });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'expense.updated' }, key: null });
      expect(audit.body.data[0]).toMatchObject({ eventLabel: 'Gasto modificado' });
      expect(audit.body.data[0].description).toMatch(/monto \$\s80\.000 → \$\s95\.000,5/);
      expect(audit.body.data[0].description).toContain(`categoría Arriendo → Publicidad`);
      expect(audit.body.data[0].description).toContain(`tienda ${alpha.store.name} → Todo el negocio`);
    });

    it('un cambio que deja todo igual responde 200 sin escribir ni auditar', async () => {
      const created = await record(expense(alphaBooks, { notes: 'Igual' }));
      const before = (await stored(created.body.id)).updatedAt;

      const res = await patch(created.body.id, { amount: 1_200_000.5, notes: 'Igual', categoryId: alphaBooks.rent });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(created.body);
      expect(await audits(created.body.id, 'expense.updated')).toEqual([]);
      expect((await stored(created.body.id)).updatedAt).toEqual(before);
    });

    it('un gasto con la categoría desactivada la conserva al editar otros campos', async () => {
      const created = await record(expense(alphaBooks, { categoryId: alphaBooks.ads }));
      await db.expenseCategory.update({ where: { id: alphaBooks.ads }, data: { isActive: false } });
      try {
        const sameCategory = await patch(created.body.id, { categoryId: alphaBooks.ads, amount: 77 });
        const noCategory = await patch(created.body.id, { notes: 'Sigue igual' });
        const toRetired = await patch(created.body.id, { categoryId: alphaBooks.retired });

        expect(sameCategory.status).toBe(200);
        expect(noCategory.body.category).toEqual({ id: alphaBooks.ads, name: 'Publicidad' });
        expect(toRetired.status).toBe(422);
        expect(toRetired.body.detail).toBe('La categoría de gasto no existe o está inactiva');
      } finally {
        await db.expenseCategory.update({ where: { id: alphaBooks.ads }, data: { isActive: true } });
      }
    });

    it.each([
      ['un monto de cero', { amount: 0 }, 'El monto debe ser mayor a 0'],
      ['más de dos decimales', { amount: 10.005 }, 'El monto admite como mucho dos decimales'],
      ['una fecha futura', () => ({ expenseDate: addDaysToBusinessDay(today, 1) }), 'La fecha del gasto no puede ser futura'],
      ['un medio de tipo crédito', () => ({ paymentMethodId: alphaBooks.credit }), 'Un gasto no se paga a crédito'],
      ['un medio inactivo', () => ({ paymentMethodId: alphaBooks.closedMethod }), 'El medio de pago no existe o está inactivo'],
      ['un medio de otra organización', () => ({ paymentMethodId: betaBooks.cash }), 'El medio de pago no existe o está inactivo'],
      ['una categoría de otra organización', () => ({ categoryId: betaBooks.rent }), 'La categoría de gasto no existe o está inactiva'],
      ['una tienda de otra organización', () => ({ storeId: beta.store.id }), 'La tienda no existe'],
    ])('rechaza %s con su mensaje y no cambia nada', async (_case, change, message) => {
      const created = await record(expense(alphaBooks));
      const body = typeof change === 'function' ? change() : change;

      const res = await patch(created.body.id, body);

      expect(res.status).toBe(422);
      expect(JSON.stringify(res.body)).toContain(message);
      expect((await stored(created.body.id)).amount.toNumber()).toBe(1_200_000.5);
      expect(await audits(created.body.id, 'expense.updated')).toEqual([]);
    });

    it('edita a un monto de miles de millones con sus dos decimales', async () => {
      const created = await record(expense(alphaBooks));

      const res = await patch(created.body.id, { amount: 9_000_000_000.12 });

      expect(res.status).toBe(200);
      expect((await stored(created.body.id)).amount.toNumber()).toBe(9_000_000_000.12);
    });

    it('un cuerpo vacío o con un campo que no existe es 422', async () => {
      const created = await record(expense(alphaBooks));

      const empty = await patch(created.body.id, {});
      const unknown = await patch(created.body.id, { shiftId: randomUUID() });
      const badId = await patch('no-es-un-uuid', { amount: 1 });

      expect([empty.status, unknown.status, badId.status]).toEqual([422, 422, 422]);
    });

    it('un gasto borrado, inexistente o de otra organización es 404', async () => {
      const gone = await record(expense(alphaBooks));
      await db.expense.update({ where: { id: gone.body.id }, data: { isDeleted: true, deletedAt: new Date() } });
      const theirs = await record(expense(betaBooks), betaOwner);

      const results = [
        await patch(gone.body.id, { amount: 1 }),
        await patch(randomUUID(), { amount: 1 }),
        await patch(theirs.body.id, { amount: 1 }),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404]);
      expect((await stored(theirs.body.id)).amount.toNumber()).toBe(1_200_000.5);
    });

    it('el administrador recibe 403 y el gasto no cambia', async () => {
      const created = await record(expense(alphaBooks));

      const res = await patch(created.body.id, { amount: 1 }, admin);

      expect(res.status).toBe(403);
      expect((await stored(created.body.id)).amount.toNumber()).toBe(1_200_000.5);
    });

    it('dos ediciones a la vez se esperan: las dos salen bien y quedan dos auditorías, sin bloqueo mutuo', async () => {
      const created = await record(expense(alphaBooks, { amount: 100 }));

      const results = await Promise.all([
        patch(created.body.id, { amount: 200 }),
        patch(created.body.id, { amount: 300, categoryId: alphaBooks.ads }),
        patch(created.body.id, { notes: 'a la vez' }),
      ]);

      expect(results.map((res) => res.status)).toEqual([200, 200, 200]);
      const rows = await audits(created.body.id, 'expense.updated');
      expect(rows).toHaveLength(3);
      const final = await stored(created.body.id);
      const last = rows.map((row) => row.newValues as Record<string, unknown>).filter((values) => 'amount' in values);
      expect(last.map((values) => values.amount)).toContain(final.amount.toNumber());
    });
  });

  describe('DELETE /expenses/{id}', () => {
    const remove = (id: string, cookie = owner) => send('delete', `${EXPENSES}/${id}`, cookie, { key: null });
    const patch = (id: string, body: object) => send('patch', `${EXPENSES}/${id}`, owner, { body, key: null });

    it('lo saca de la lista y del total sin eliminarlo de la base', async () => {
      const day = addDaysToBusinessDay(today, -70);
      const kept = await record(expense(alphaBooks, { expenseDate: day, amount: 100 }));
      const gone = await record(expense(alphaBooks, { expenseDate: day, amount: 200 }));

      const res = await remove(gone.body.id);
      const page = await list({ from: day, to: day });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: gone.body.id });
      expect(page.body.data.map((row: { id: string }) => row.id)).toEqual([kept.body.id]);
      expect(page.body.summary).toEqual({ count: 1, total: 100 });
      expect(await db.expense.findUnique({ where: { id: gone.body.id } })).toMatchObject({
        isDeleted: true,
        deletedAt: expect.any(Date),
        amount: expect.anything(),
      });
    });

    it('queda en la Auditoría con lo que se borró', async () => {
      const created = await record(expense(alphaBooks, { amount: 33_000, storeId: alpha.store.id, notes: 'Por error' }));

      await remove(created.body.id);

      const rows = await db.auditLog.findMany({
        where: { targetId: created.body.id, metadata: { path: ['event'], equals: 'expense.deleted' } },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actorUserId: alpha.owner.id,
        action: 'SOFT_DELETE',
        storeId: alpha.store.id,
        oldValues: {
          expenseDate: today,
          amount: 33_000,
          categoryId: alphaBooks.rent,
          paymentMethodId: alphaBooks.transfer,
          storeId: alpha.store.id,
          notes: 'Por error',
        },
      });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'expense.deleted' }, key: null });
      expect(audit.body.data[0]).toMatchObject({ eventLabel: 'Gasto borrado' });
      expect(audit.body.data[0].description).toContain('Arriendo por');
    });

    it('borrarlo otra vez, o editarlo después, es 404 y no audita de nuevo', async () => {
      const created = await record(expense(alphaBooks));
      await remove(created.body.id);

      const again = await remove(created.body.id);
      const edited = await patch(created.body.id, { amount: 1 });

      expect([again.status, edited.status]).toEqual([404, 404]);
      expect(await db.auditLog.count({ where: { targetId: created.body.id, action: 'SOFT_DELETE' } })).toBe(1);
    });

    it('uno inexistente, de otra organización o con un id que no es uuid no se borra', async () => {
      const theirs = await record(expense(betaBooks), betaOwner);

      const results = [await remove(randomUUID()), await remove(theirs.body.id), await remove('no-es-un-uuid')];

      expect(results.map((res) => res.status)).toEqual([404, 404, 422]);
      expect((await db.expense.findUniqueOrThrow({ where: { id: theirs.body.id } })).isDeleted).toBe(false);
    });

    it('el administrador recibe 403 y el gasto sigue', async () => {
      const created = await record(expense(alphaBooks));

      const res = await remove(created.body.id, admin);

      expect(res.status).toBe(403);
      expect((await db.expense.findUniqueOrThrow({ where: { id: created.body.id } })).isDeleted).toBe(false);
    });

    it('una edición y un borrado a la vez: ninguna se bloquea, y gana el orden de los bloqueos', async () => {
      const created = await record(expense(alphaBooks, { amount: 500 }));

      const [edited, removed] = await Promise.all([
        patch(created.body.id, { amount: 600 }),
        remove(created.body.id),
      ]);

      expect(removed.status).toBe(200);
      expect([200, 404]).toContain(edited.status);
      const edits = await db.auditLog.count({
        where: { targetId: created.body.id, metadata: { path: ['event'], equals: 'expense.updated' } },
      });
      expect(edits).toBe(edited.status === 200 ? 1 : 0);
      expect((await db.expense.findUniqueOrThrow({ where: { id: created.body.id } })).isDeleted).toBe(true);
    });

    it('dos borrados a la vez: uno borra y el otro es 404, con una sola auditoría', async () => {
      const created = await record(expense(alphaBooks));

      const results = await Promise.all([remove(created.body.id), remove(created.body.id)]);

      expect(results.map((res) => res.status).sort()).toEqual([200, 404]);
      expect(await db.auditLog.count({ where: { targetId: created.body.id, action: 'SOFT_DELETE' } })).toBe(1);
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
