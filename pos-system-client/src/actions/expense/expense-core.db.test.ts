import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { businessDayKey } from '@pos/core/business-day';
import { RuleError } from '@pos/core/errors';
import {
  createExpenseCategory,
  deleteExpenseCategory,
  updateExpenseCategory,
} from '@pos/core/expense-categories';
import {
  deleteExpense,
  listExpenseCategories,
  listExpenses,
  NO_STORE,
  RANGE_MESSAGE,
  recordExpense,
  updateExpense,
} from '@pos/core/expenses';
import { appDb, ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

interface Tenant {
  organizationId: string;
  userId: string;
  categoryId: string;
  paymentMethodId: string;
}

const db = ownerDb();
let current = '';
const app = appDb(() => current);
const NOTE = `CI-579-${Date.now()}`;
let demo: Tenant;
let isolation: Tenant;

const tenant = async (name: string, email: string): Promise<Tenant> => {
  const organizationId = (await db.organization.findFirstOrThrow({ where: { name, isDeleted: false } })).id;
  const userId = (await db.user.findFirstOrThrow({ where: { email } })).id;
  const categoryId = (await db.expenseCategory.findFirstOrThrow({ where: { organizationId, name: 'Arriendo' } })).id;
  const paymentMethodId = (
    await db.paymentMethod.create({ data: { organizationId, name: `${NOTE} efectivo`, type: 'CASH' } })
  ).id;
  return { organizationId, userId, categoryId, paymentMethodId };
};

const owner = (t: Tenant) => ({ organizationId: t.organizationId, userId: t.userId, role: 'OWNER' as const, storeId: null });

const as = <T>(t: Tenant, run: () => Promise<T>) => {
  current = t.organizationId;
  return run();
};

before(async () => {
  demo = await tenant('Pos Demo Org', 'propietario@pos.test');
  isolation = await tenant('Pos Isolation Org', 'propietario.isolation@pos.test');
});

after(async () => {
  const created = await db.expense.findMany({ where: { notes: NOTE }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { targetType: 'expense', targetId: { in: created.map(({ id }) => id) } } });
  await db.expense.deleteMany({ where: { notes: NOTE } });
  await db.paymentMethod.deleteMany({ where: { name: { startsWith: NOTE } } });
  await app.$disconnect();
  await db.$disconnect();
});

const record = (t: Tenant, extra: object = {}) =>
  as(t, () =>
    app.$transaction((tx) =>
      recordExpense(tx, owner(t), { categoryId: t.categoryId, paymentMethodId: t.paymentMethodId, amount: 1_000, notes: NOTE, ...extra }),
    ),
  );

test('cada negocio sembrado tiene la lista inicial de categorías de gasto', async () => {
  for (const t of [demo, isolation]) {
    const page = await as(t, () => listExpenseCategories(app, owner(t), {}, { limit: 100 }));
    assert.deepEqual(
      page.data.map(({ name }) => name).sort(),
      ['Arriendo', 'Mantenimiento', 'Nómina', 'Otros', 'Publicidad', 'Servicios públicos', 'Transporte'].sort(),
    );
  }
});

test('con la conexión de la web (RLS), un negocio no ve ni usa los gastos ni las categorías del otro', async () => {
  const mine = await record(demo, { amount: 1_500 });
  const theirs = await record(isolation, { amount: 9_900 });
  const today = businessDayKey(new Date());

  const page = await as(demo, () => listExpenses(app, owner(demo), { from: today, to: today }, { limit: 100 }));
  const ids = page.data.map(({ id }) => id);
  assert.ok(ids.includes(mine.id));
  assert.ok(!ids.includes(theirs.id));

  await assert.rejects(
    record(demo, { categoryId: isolation.categoryId }),
    (error) => error instanceof RuleError && error.message === 'La categoría de gasto no existe o está inactiva',
  );
  await assert.rejects(
    as(demo, () => app.expense.findFirstOrThrow({ where: { id: theirs.id } })),
    'la base no entrega la fila de otra organización aunque se pida por id',
  );
  await assert.rejects(
    as(demo, () =>
      app.expense.create({
        data: {
          organizationId: isolation.organizationId,
          expenseDate: new Date(`${today}T00:00:00.000Z`),
          categoryId: isolation.categoryId,
          paymentMethodId: isolation.paymentMethodId,
          amount: 1,
          notes: NOTE,
          createdById: demo.userId,
        },
      }),
    ),
    'la política de la base rechaza escribir en otra organización',
  );
});

test('con la conexión de la web (RLS), los filtros combinan fechas, categoría y tienda, y el total es el de lo filtrado', async () => {
  const store = await db.store.findFirstOrThrow({ where: { organizationId: demo.organizationId, isDeleted: false } });
  const other = await db.expenseCategory.findFirstOrThrow({ where: { organizationId: demo.organizationId, name: 'Otros' } });
  const day = '2026-01-15';
  const inStore = await record(demo, { expenseDate: day, amount: 300, storeId: store.id });
  const general = await record(demo, { expenseDate: day, amount: 700 });
  const generalOther = await record(demo, { expenseDate: day, amount: 50, categoryId: other.id });
  await record(demo, { expenseDate: '2026-01-16', amount: 9 });
  const run = (filters: object, t: Tenant = demo) =>
    as(t, () => listExpenses(app, owner(t), filters, { limit: 100 }));
  const ids = (page: { data: { id: string }[] }) => page.data.map(({ id }) => id).sort();

  const none = await run({ from: day, to: day, storeId: NO_STORE });
  assert.deepEqual(ids(none), [general.id, generalOther.id].sort());
  assert.deepEqual(none.summary, { count: 2, total: 750 });

  const byStore = await run({ from: day, to: day, storeId: store.id });
  assert.deepEqual(ids(byStore), [inStore.id]);

  const byCategory = await run({ from: day, to: day, storeId: NO_STORE, categoryId: other.id });
  assert.deepEqual(byCategory.summary, { count: 1, total: 50 });

  const foreign = await run({ from: day, to: day, categoryId: isolation.categoryId });
  assert.deepEqual(foreign.summary, { count: 0, total: 0 });

  await assert.rejects(
    run({ from: '2026-01-16', to: day }),
    (error) => error instanceof RuleError && error.message === RANGE_MESSAGE,
  );
});

test('con la conexión de la web (RLS), un negocio no edita ni borra el gasto del otro', async () => {
  const theirs = await record(isolation, { amount: 7_700 });

  await assert.rejects(
    as(demo, () => app.$transaction((tx) => updateExpense(tx, owner(demo), theirs.id, { amount: 1 }))),
    (error) => error instanceof RuleError && error.kind === 'NOT_FOUND',
  );
  await assert.rejects(
    as(demo, () => app.$transaction((tx) => deleteExpense(tx, owner(demo), theirs.id))),
    (error) => error instanceof RuleError && error.kind === 'NOT_FOUND',
  );
  const intact = await db.expense.findUniqueOrThrow({ where: { id: theirs.id } });
  assert.equal(intact.amount.toNumber(), 7_700);
  assert.equal(intact.isDeleted, false);
});

test('editar y borrar a la vez sobre el mismo gasto no se bloquea: se esperan y uno solo gana el borrado', async () => {
  const target = await record(demo, { amount: 100 });

  const settled = await Promise.allSettled([
    as(demo, () => app.$transaction((tx) => updateExpense(tx, owner(demo), target.id, { amount: 200 }))),
    as(demo, () => app.$transaction((tx) => updateExpense(tx, owner(demo), target.id, { amount: 300 }))),
    as(demo, () => app.$transaction((tx) => deleteExpense(tx, owner(demo), target.id))),
  ]);

  for (const result of settled) {
    if (result.status === 'rejected') assert.ok(result.reason instanceof RuleError && result.reason.kind === 'NOT_FOUND');
  }
  assert.equal(settled[2]?.status, 'fulfilled');
  const final = await db.expense.findUniqueOrThrow({ where: { id: target.id } });
  assert.equal(final.isDeleted, true);
  const audits = await db.auditLog.findMany({ where: { targetId: target.id } });
  const deletes = audits.filter((row) => row.action === 'SOFT_DELETE');
  assert.equal(deletes.length, 1);
});

test('con la conexión de la web (RLS), un negocio no renombra ni borra la categoría de gasto del otro, y crea la suya aunque se llame igual', async () => {
  const name = `${NOTE} Empaques`;
  const mine = await as(demo, () => app.$transaction((tx) => createExpenseCategory(tx, owner(demo), { name })));
  const theirs = await as(isolation, () => app.$transaction((tx) => createExpenseCategory(tx, owner(isolation), { name: name.toUpperCase() })));

  await assert.rejects(
    as(demo, () => app.$transaction((tx) => updateExpenseCategory(tx, owner(demo), theirs.id, { name: 'Robada' }))),
    (error) => error instanceof RuleError && error.kind === 'NOT_FOUND',
  );
  await assert.rejects(
    as(demo, () => app.$transaction((tx) => deleteExpenseCategory(tx, owner(demo), theirs.id))),
    (error) => error instanceof RuleError && error.kind === 'NOT_FOUND',
  );
  await assert.rejects(
    as(demo, () => app.$transaction((tx) => createExpenseCategory(tx, owner(demo), { name: name.toLowerCase() }))),
    (error) => error instanceof RuleError && error.kind === 'CONFLICT',
  );
  await as(demo, () => app.$transaction((tx) => deleteExpenseCategory(tx, owner(demo), mine.id)));
  await as(isolation, () => app.$transaction((tx) => deleteExpenseCategory(tx, owner(isolation), theirs.id)));
  await db.auditLog.deleteMany({ where: { targetType: 'expense_category', targetId: { in: [mine.id, theirs.id] } } });
  await db.expenseCategory.deleteMany({ where: { id: { in: [mine.id, theirs.id] } } });
});
