import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { businessDayKey } from '@pos/core/business-day';
import { RuleError } from '@pos/core/errors';
import { listExpenseCategories, listExpenses, recordExpense } from '@pos/core/expenses';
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
