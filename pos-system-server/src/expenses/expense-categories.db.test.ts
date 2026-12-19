import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const CATEGORIES = '/api/v1/expense-categories';
const EXPENSES = '/api/v1/expenses';

describe('categorías de gasto por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let cash: string;
  const today = businessDayKey(new Date());

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { body, query, key }: { body?: object; query?: object; key?: string } = {},
  ) => {
    let pending = request(app)[method](path).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(
      contract,
      res,
      method,
      path.replace(/\/expense-categories\/[^/]+$/, '/expense-categories/{id}').replace(/\/expenses\/[^/]+$/, '/expenses/{id}'),
    );
    return res;
  };

  const create = (body: object, cookie = owner) => send('post', CATEGORIES, cookie, { body });
  const rename = (id: string, body: object, cookie = owner) => send('patch', `${CATEGORIES}/${id}`, cookie, { body });
  const remove = (id: string, cookie = owner) => send('delete', `${CATEGORIES}/${id}`, cookie);
  const names = async (status = 'all', cookie = owner) =>
    ((await send('get', CATEGORIES, cookie, { query: { status } })).body.data as { name: string }[]).map((row) => row.name);
  const record = (categoryId: string, extra: object = {}, cookie = owner) =>
    send('post', EXPENSES, cookie, { key: randomUUID(), body: { expenseDate: today, categoryId, amount: 5_000, paymentMethodId: cash, ...extra } });
  const category = (name: string, tenant: Tenant = alpha, isActive = true) =>
    db.expenseCategory.create({ data: { organizationId: tenant.organization.id, name, isActive } });
  const events = (targetId: string, event: string) =>
    db.auditLog.findMany({ where: { targetId, metadata: { path: ['event'], equals: event } } });
  const unique = (label: string) => `${label} ${randomUUID().slice(0, 6)}`;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Efectivo', type: 'CASH' } })).id;
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('POST /expense-categories', () => {
    it('agrega una categoría activa, sin Idempotency-Key, con el nombre sin espacios sobrantes', async () => {
      const res = await create({ name: '  Empaques  ' });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: expect.any(String), name: 'Empaques', isActive: true });
      expect(await names('active')).toContain('Empaques');
    });

    it('queda en la Auditoría con quién y qué nombre, y la Auditoría la describe', async () => {
      const name = unique('Seguros');

      const res = await create({ name });

      const [row] = await events(res.body.id, 'expense_category.created');
      expect(row).toMatchObject({
        actorUserId: alpha.owner.id,
        organizationId: alpha.organization.id,
        action: 'CREATE',
        targetType: 'expense_category',
        newValues: { name },
      });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'expense_category.created' } });
      expect(audit.body.data[0]).toMatchObject({ eventLabel: 'Categoría de gasto creada', description: name });
    });

    it.each([
      ['el mismo nombre', (name: string) => name],
      ['el mismo nombre con otras mayúsculas', (name: string) => name.toUpperCase()],
      ['el mismo nombre con espacios alrededor', (name: string) => `  ${name.toLowerCase()} `],
    ])('rechaza %s con 409 y no crea nada', async (_case, variant) => {
      const existing = await category(unique('Arrendamientos'));
      const before = await db.expenseCategory.count({ where: { organizationId: alpha.organization.id } });

      const res = await create({ name: variant(existing.name) });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Ya existe una categoría de gasto con ese nombre');
      expect(await db.expenseCategory.count({ where: { organizationId: alpha.organization.id } })).toBe(before);
    });

    it('otra organización sí puede llamarla igual, y el nombre de una borrada se puede usar de nuevo', async () => {
      const name = unique('Comisiones');
      await category(name, beta);
      expect((await create({ name })).status).toBe(201);
      const gone = await create({ name: unique('Viejas') });
      await remove(gone.body.id);

      expect((await create({ name: gone.body.name })).status).toBe(201);
    });

    it.each([
      ['sin nombre', {}],
      ['un nombre vacío', { name: '   ' }],
      ['un nombre de más de 100 caracteres', { name: 'x'.repeat(101) }],
      ['un campo que no existe', { name: 'Con campo', isActive: false }],
    ])('con %s responde 422', async (_case, body) => {
      const before = await db.expenseCategory.count({ where: { organizationId: alpha.organization.id } });

      const res = await create(body);

      expect(res.status).toBe(422);
      expect(await db.expenseCategory.count({ where: { organizationId: alpha.organization.id } })).toBe(before);
    });

    it('dos altas del mismo nombre a la vez: una sale y la otra es 409', async () => {
      const name = unique('Gemelas');

      const results = await Promise.all([create({ name }), create({ name: name.toUpperCase() })]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await db.expenseCategory.count({ where: { organizationId: alpha.organization.id, name: { equals: name, mode: 'insensitive' } } })).toBe(1);
    });
  });

  describe('PATCH /expense-categories/{id}', () => {
    it('renombrar se refleja en los gastos viejos', async () => {
      const old = await category(unique('Luz'));
      const spent = await record(old.id);
      const name = unique('Energía');

      const res = await rename(old.id, { name });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: old.id, name, isActive: true });
      const page = await send('get', EXPENSES, owner, { query: { categoryId: old.id } });
      expect(page.body.data.find((row: { id: string }) => row.id === spent.body.id).category).toEqual({ id: old.id, name });
    });

    it('desactivar la saca de las activas y no deja registrar, pero sus gastos siguen en la lista; activarla la devuelve', async () => {
      const row = await category(unique('Vigilancia'));
      const spent = await record(row.id);

      const off = await rename(row.id, { isActive: false });

      expect(off.body).toMatchObject({ id: row.id, isActive: false });
      expect(await names('active')).not.toContain(row.name);
      expect(await names('inactive')).toContain(row.name);
      const refused = await record(row.id);
      expect(refused.status).toBe(422);
      expect(refused.body.detail).toBe('La categoría de gasto no existe o está inactiva');
      const page = await send('get', EXPENSES, owner, { query: { categoryId: row.id } });
      expect(page.body.data.map((item: { id: string }) => item.id)).toEqual([spent.body.id]);

      const on = await rename(row.id, { isActive: true });

      expect(on.body.isActive).toBe(true);
      expect((await record(row.id)).status).toBe(201);
    });

    it('queda en la Auditoría solo con lo que cambió, antes y después', async () => {
      const row = await category(unique('Aseo'));
      const name = unique('Limpieza');

      await rename(row.id, { name, isActive: false });
      await rename(row.id, { isActive: true });

      const logs = (await events(row.id, 'expense_category.updated')).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      expect(logs.map((log) => [log.oldValues, log.newValues])).toEqual([
        [
          { name: row.name, isActive: true },
          { name, isActive: false },
        ],
        [{ isActive: false }, { isActive: true }],
      ]);
      expect(logs[0]).toMatchObject({ action: 'UPDATE', actorUserId: alpha.owner.id, targetType: 'expense_category' });
      const audit = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'expense_category.updated' } });
      expect(audit.body.data.map((item: { description: string }) => item.description)).toEqual(
        expect.arrayContaining([`nombre ${row.name} → ${name}, desactivada`, 'activada']),
      );
    });

    it('un cambio que deja todo igual responde 200 sin auditar; cambiar solo las mayúsculas de su propio nombre sí se puede', async () => {
      const row = await category(unique('Gas'));

      const same = await rename(row.id, { name: row.name, isActive: true });
      const caps = await rename(row.id, { name: row.name.toUpperCase() });

      expect(same.status).toBe(200);
      expect(caps.status).toBe(200);
      expect(caps.body.name).toBe(row.name.toUpperCase());
      expect(await events(row.id, 'expense_category.updated')).toHaveLength(1);
    });

    it('con el nombre de otra categoría, sin importar las mayúsculas, es 409 y no cambia', async () => {
      const first = await category(unique('Papelería'));
      const second = await category(unique('Útiles'));

      const res = await rename(second.id, { name: first.name.toLowerCase() });

      expect(res.status).toBe(409);
      expect((await db.expenseCategory.findUniqueOrThrow({ where: { id: second.id } })).name).toBe(second.name);
    });

    it.each([
      ['un cuerpo vacío', {}],
      ['un nombre vacío', { name: '  ' }],
      ['un campo que no existe', { color: 'rojo' }],
    ])('con %s responde 422', async (_case, body) => {
      const row = await category(unique('Varios'));

      expect((await rename(row.id, body)).status).toBe(422);
    });

    it('una borrada, inexistente o de otra organización es 404; el administrador, 403', async () => {
      const row = await category(unique('Mía'));
      const theirs = await category(unique('Suya'), beta);
      const gone = await create({ name: unique('Borrada') });
      await remove(gone.body.id);

      const results = [
        await rename(gone.body.id, { name: 'X' }),
        await rename(randomUUID(), { name: 'X' }),
        await rename(theirs.id, { name: 'X' }),
        await rename(row.id, { name: 'X' }, admin),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404, 403]);
      expect((await db.expenseCategory.findUniqueOrThrow({ where: { id: theirs.id } })).name).toBe(theirs.name);
      expect((await db.expenseCategory.findUniqueOrThrow({ where: { id: row.id } })).name).toBe(row.name);
    });

    it('renombrar a la vez que se registra un gasto en ella: las dos salen y el gasto queda con el nombre nuevo', async () => {
      const row = await category(unique('Agua'));
      const name = unique('Acueducto');

      const [renamed, recorded] = await Promise.all([rename(row.id, { name }), record(row.id)]);

      expect([renamed.status, recorded.status]).toEqual([200, 201]);
      const [log] = await db.auditLog.findMany({ where: { targetId: recorded.body.id } });
      expect([row.name, name]).toContain((log?.newValues as { category: string }).category);
      const page = await send('get', EXPENSES, owner, { query: { categoryId: row.id } });
      expect(page.body.data[0].category.name).toBe(name);
    });

    it('desactivar a la vez que se registra un gasto: no queda un gasto sin su registro ni uno en una categoría inactiva fuera de orden', async () => {
      const row = await category(unique('Internet'));

      const [off, recorded] = await Promise.all([rename(row.id, { isActive: false }), record(row.id)]);

      expect(off.status).toBe(200);
      expect([201, 422]).toContain(recorded.status);
      const count = await db.expense.count({ where: { categoryId: row.id } });
      expect(count).toBe(recorded.status === 201 ? 1 : 0);
    });
  });

  describe('DELETE /expense-categories/{id}', () => {
    it('borra una categoría sin gastos: sale de la lista, queda marcada en la base y en la Auditoría', async () => {
      const row = await category(unique('Sobrante'));

      const res = await remove(row.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: row.id });
      expect(await names('all')).not.toContain(row.name);
      expect(await db.expenseCategory.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
        isDeleted: true,
        deletedAt: expect.any(Date),
      });
      const [log] = await events(row.id, 'expense_category.deleted');
      expect(log).toMatchObject({ action: 'SOFT_DELETE', actorUserId: alpha.owner.id, oldValues: { name: row.name } });
    });

    it('con gastos no se borra: 409 que propone desactivarla, y no cambia ni audita', async () => {
      const row = await category(unique('Con gastos'));
      await record(row.id);
      await record(row.id);

      const res = await remove(row.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(
        `La categoría ${row.name} tiene 2 gastos y no se puede borrar. Desactívala para que deje de salir al registrar y conserva su historial`,
      );
      expect((await db.expenseCategory.findUniqueOrThrow({ where: { id: row.id } })).isDeleted).toBe(false);
      expect(await events(row.id, 'expense_category.deleted')).toHaveLength(0);
    });

    it('si todos sus gastos ya se borraron, sí se puede borrar', async () => {
      const row = await category(unique('Vacía'));
      const spent = await record(row.id);
      await send('delete', `${EXPENSES}/${spent.body.id}`, owner);

      expect((await remove(row.id)).status).toBe(200);
    });

    it('una ya borrada, inexistente o de otra organización es 404 y el administrador 403', async () => {
      const row = await category(unique('Propia'));
      const theirs = await category(unique('Ajena'), beta);
      const gone = await category(unique('Hecha'));
      await remove(gone.id);

      const results = [
        await remove(gone.id),
        await remove(randomUUID()),
        await remove(theirs.id),
        await remove(row.id, admin),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404, 403]);
      expect((await db.expenseCategory.findUniqueOrThrow({ where: { id: theirs.id } })).isDeleted).toBe(false);
      expect((await db.expenseCategory.findUniqueOrThrow({ where: { id: row.id } })).isDeleted).toBe(false);
    });

    it('borrar a la vez que se registra un gasto: nunca queda un gasto en una categoría borrada', async () => {
      const outcomes: string[] = [];
      for (let round = 0; round < 6; round += 1) {
        const row = await category(unique(`Carrera ${round}`));

        const [deleted, recorded] = await Promise.all([remove(row.id), record(row.id)]);

        const stored = await db.expenseCategory.findUniqueOrThrow({ where: { id: row.id } });
        const expenses = await db.expense.count({ where: { categoryId: row.id, isDeleted: false } });
        if (deleted.status === 200) {
          expect(recorded.status).toBe(422);
          expect([stored.isDeleted, expenses]).toEqual([true, 0]);
        } else {
          expect([deleted.status, recorded.status]).toEqual([409, 201]);
          expect([stored.isDeleted, expenses]).toEqual([false, 1]);
        }
        outcomes.push(`${deleted.status}/${recorded.status}`);
      }
      expect(outcomes.length).toBe(6);
    });

    it('borrar a la vez que se mueve un gasto a ella con una edición: tampoco queda un gasto en una borrada', async () => {
      const from = await category(unique('Origen'));
      const target = await category(unique('Destino'));
      const spent = await record(from.id);

      const [deleted, moved] = await Promise.all([
        remove(target.id),
        send('patch', `${EXPENSES}/${spent.body.id}`, owner, { body: { categoryId: target.id } }),
      ]);

      const stored = await db.expenseCategory.findUniqueOrThrow({ where: { id: target.id } });
      const inside = await db.expense.count({ where: { categoryId: target.id } });
      expect([stored.isDeleted, inside, moved.status]).toEqual(deleted.status === 200 ? [true, 0, 422] : [false, 1, 200]);
    });
  });

  it('el administrador no lista, agrega, renombra ni borra categorías: 403 y nada cambia', async () => {
    const row = await category(unique('Intocable'));

    const results = [
      await send('get', CATEGORIES, admin),
      await create({ name: unique('Nueva') }, admin),
      await rename(row.id, { name: 'Otra' }, admin),
      await remove(row.id, admin),
    ];

    expect(results.map((res) => res.status)).toEqual([403, 403, 403, 403]);
    expect(await db.expenseCategory.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ name: row.name, isDeleted: false });
  });

  it('una organización no ve ni toca las categorías de la otra', async () => {
    const row = await category(unique('Solo alfa'));

    expect(await names('all', betaOwner)).not.toContain(row.name);
    expect((await rename(row.id, { name: 'Robada' }, betaOwner)).status).toBe(404);
    expect((await remove(row.id, betaOwner)).status).toBe(404);
  });

  it('@pos/api-client agrega, renombra, desactiva y borra una categoría', async () => {
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const created = await unwrap(api.POST('/api/v1/expense-categories', { body: { name: 'Empaques' } }));
      const renamed = await unwrap(
        api.PATCH('/api/v1/expense-categories/{id}', { params: { path: { id: created.id } }, body: { name: 'Bolsas', isActive: false } }),
      );
      const removed = await unwrap(api.DELETE('/api/v1/expense-categories/{id}', { params: { path: { id: created.id } } }));

      expect(renamed).toEqual({ id: created.id, name: 'Bolsas', isActive: false });
      expect(removed).toEqual({ id: created.id });
    } finally {
      await server.close();
    }
  });
});
