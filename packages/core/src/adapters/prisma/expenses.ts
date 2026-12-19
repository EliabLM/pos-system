import type { PaymentType } from '../../generated/prisma/enums.js';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit } from './audit.js';
import { lockExpenseCategory } from './expense-categories.js';

export const FUTURE_DATE_MESSAGE = 'La fecha del gasto no puede ser futura';
export const INVALID_DATE_MESSAGE = 'La fecha del gasto no es válida';
export const AMOUNT_MESSAGE = 'El monto debe ser mayor a 0';
export const AMOUNT_TOO_LARGE_MESSAGE = 'El monto no puede pasar de 9.999.999.999,99';
export const AMOUNT_DECIMALS_MESSAGE = 'El monto admite como mucho dos decimales';
export const CREDIT_MESSAGE = 'Un gasto no se paga a crédito';
export const PAYMENT_METHOD_MESSAGE = 'El medio de pago no existe o está inactivo';
export const CATEGORY_MESSAGE = 'La categoría de gasto no existe o está inactiva';
export const STORE_MESSAGE = 'La tienda no existe';
export const RANGE_MESSAGE = 'La fecha inicial no puede ser posterior a la final';
export const NO_STORE = 'none';
export const NOT_FOUND_MESSAGE = 'El gasto no existe';
export const NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
const MAX_CENTS = 999_999_999_999;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface NewExpense {
  expenseDate?: string | undefined;
  categoryId: string;
  amount: number;
  paymentMethodId: string;
  storeId?: string | null | undefined;
  notes?: string | null | undefined;
}

export interface ExpenseView {
  id: string;
  expenseDate: string;
  amount: number;
  category: { id: string; name: string };
  paymentMethod: { id: string; name: string; type: PaymentType };
  store: { id: string; name: string } | null;
  notes: string | null;
  createdBy: { id: string; name: string };
  createdAt: Date;
}

const expenseSelect = {
  id: true,
  expenseDate: true,
  amount: true,
  notes: true,
  createdAt: true,
  category: { select: { id: true, name: true } },
  paymentMethod: { select: { id: true, name: true, type: true } },
  store: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.ExpenseSelect;

type ExpenseRow = Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

const toView = (row: ExpenseRow): ExpenseView => ({
  id: row.id,
  expenseDate: dayOf(row.expenseDate),
  amount: row.amount.toNumber(),
  category: row.category,
  paymentMethod: row.paymentMethod,
  store: row.store,
  notes: row.notes,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
});

function expenseDay(value: string | undefined, now: Date): string {
  const today = businessDayKey(now);
  if (value === undefined) return today;
  if (!isBusinessDay(value) || dayOf(dateOf(value)) !== value) throw new RuleError('INVALID', INVALID_DATE_MESSAGE);
  if (value > today) throw new RuleError('INVALID', FUTURE_DATE_MESSAGE);
  return value;
}

function amountInCents(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) throw new RuleError('INVALID', AMOUNT_MESSAGE);
  const cents = Math.round(amount * 100);
  if (Math.abs(cents - amount * 100) > 1e-6) throw new RuleError('INVALID', AMOUNT_DECIMALS_MESSAGE);
  if (cents > MAX_CENTS) throw new RuleError('INVALID', AMOUNT_TOO_LARGE_MESSAGE);
  return cents;
}

export async function recordExpense(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: NewExpense,
  now: Date = new Date(),
): Promise<ExpenseView> {
  assertOwner(actor);
  const { organizationId } = actor;
  const expenseDate = expenseDay(input.expenseDate, now);
  const cents = amountInCents(input.amount);

  const method = await tx.paymentMethod.findFirst({
    where: { id: input.paymentMethodId, organizationId, isDeleted: false, isActive: true },
    select: { name: true, type: true },
  });
  if (!method) throw new RuleError('INVALID', PAYMENT_METHOD_MESSAGE);
  if (method.type === 'CREDIT') throw new RuleError('INVALID', CREDIT_MESSAGE);

  await lockExpenseCategory(tx, organizationId, input.categoryId, 'share');
  const category = await tx.expenseCategory.findFirst({
    where: { id: input.categoryId, organizationId, isDeleted: false, isActive: true },
    select: { name: true },
  });
  if (!category) throw new RuleError('INVALID', CATEGORY_MESSAGE);

  const storeId = input.storeId ?? null;
  const store = storeId
    ? await tx.store.findFirst({ where: { id: storeId, organizationId, isDeleted: false }, select: { name: true } })
    : null;
  if (storeId && !store) throw new RuleError('INVALID', STORE_MESSAGE);

  const notes = input.notes?.trim() || null;
  const row = await tx.expense.create({
    data: {
      organizationId,
      expenseDate: dateOf(expenseDate),
      categoryId: input.categoryId,
      amount: cents / 100,
      paymentMethodId: input.paymentMethodId,
      storeId,
      notes,
      createdById: actor.userId,
    },
    select: expenseSelect,
  });
  await audit(tx, actor, 'expense.created', {
    targetType: 'expense',
    targetId: row.id,
    storeId,
    newValues: {
      expenseDate,
      amount: cents / 100,
      category: category.name,
      paymentMethod: method.name,
      store: store?.name ?? null,
      notes,
    },
  });
  return toView(row);
}

export interface ExpenseChanges {
  expenseDate?: string | undefined;
  categoryId?: string | undefined;
  amount?: number | undefined;
  paymentMethodId?: string | undefined;
  storeId?: string | null | undefined;
  notes?: string | null | undefined;
}

async function lockExpense(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  const [locked] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM expenses
    WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!locked) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  return tx.expense.findFirstOrThrow({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: { ...expenseSelect, categoryId: true, paymentMethodId: true, storeId: true },
  });
}

export async function updateExpense(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  changes: ExpenseChanges,
  now: Date = new Date(),
): Promise<ExpenseView> {
  assertOwner(actor);
  const { organizationId } = actor;
  if (Object.values(changes).every((value) => value === undefined)) throw new RuleError('INVALID', NO_CHANGES_MESSAGE);
  const current = await lockExpense(tx, actor, id);
  const view = toView(current);

  const expenseDate = changes.expenseDate === undefined ? view.expenseDate : expenseDay(changes.expenseDate, now);
  const cents = changes.amount === undefined ? Math.round(view.amount * 100) : amountInCents(changes.amount);
  const notes = changes.notes === undefined ? view.notes : changes.notes?.trim() || null;

  const categoryId = changes.categoryId ?? current.categoryId;
  let categoryName = view.category.name;
  if (categoryId !== current.categoryId) {
    await lockExpenseCategory(tx, organizationId, categoryId, 'share');
    const category = await tx.expenseCategory.findFirst({
      where: { id: categoryId, organizationId, isDeleted: false, isActive: true },
      select: { name: true },
    });
    if (!category) throw new RuleError('INVALID', CATEGORY_MESSAGE);
    categoryName = category.name;
  }

  const paymentMethodId = changes.paymentMethodId ?? current.paymentMethodId;
  let methodName = view.paymentMethod.name;
  if (paymentMethodId !== current.paymentMethodId) {
    const method = await tx.paymentMethod.findFirst({
      where: { id: paymentMethodId, organizationId, isDeleted: false, isActive: true },
      select: { name: true, type: true },
    });
    if (!method) throw new RuleError('INVALID', PAYMENT_METHOD_MESSAGE);
    if (method.type === 'CREDIT') throw new RuleError('INVALID', CREDIT_MESSAGE);
    methodName = method.name;
  }

  const storeId = changes.storeId === undefined ? current.storeId : changes.storeId;
  let storeName = view.store?.name ?? null;
  if (storeId !== current.storeId) {
    const store = storeId
      ? await tx.store.findFirst({ where: { id: storeId, organizationId, isDeleted: false }, select: { name: true } })
      : null;
    if (storeId && !store) throw new RuleError('INVALID', STORE_MESSAGE);
    storeName = store?.name ?? null;
  }

  const before = {
    expenseDate: view.expenseDate,
    amount: view.amount,
    category: view.category.name,
    paymentMethod: view.paymentMethod.name,
    store: view.store?.name ?? null,
    notes: view.notes,
  };
  const after = {
    expenseDate,
    amount: cents / 100,
    category: categoryName,
    paymentMethod: methodName,
    store: storeName,
    notes,
  };
  const differs: Record<keyof typeof before, boolean> = {
    expenseDate: before.expenseDate !== after.expenseDate,
    amount: before.amount !== after.amount,
    category: categoryId !== current.categoryId,
    paymentMethod: paymentMethodId !== current.paymentMethodId,
    store: storeId !== current.storeId,
    notes: before.notes !== after.notes,
  };
  const keys = (Object.keys(differs) as (keyof typeof before)[]).filter((key) => differs[key]);
  if (!keys.length) return view;

  const row = await tx.expense.update({
    where: { id },
    data: {
      expenseDate: dateOf(expenseDate),
      amount: cents / 100,
      categoryId,
      paymentMethodId,
      storeId,
      notes,
    },
    select: expenseSelect,
  });
  const pick = (values: typeof before) => Object.fromEntries(keys.map((key) => [key, values[key]]));
  await audit(tx, actor, 'expense.updated', {
    targetType: 'expense',
    targetId: id,
    storeId,
    oldValues: pick(before),
    newValues: pick(after),
  });
  return toView(row);
}

export async function deleteExpense(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const current = toView(await lockExpense(tx, actor, id));
  await tx.expense.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'expense.deleted', {
    targetType: 'expense',
    targetId: id,
    storeId: current.store?.id ?? null,
    oldValues: {
      expenseDate: current.expenseDate,
      amount: current.amount,
      category: current.category.name,
      paymentMethod: current.paymentMethod.name,
      store: current.store?.name ?? null,
      notes: current.notes,
    },
  });
}

export interface ExpenseFilters {
  from?: string | undefined;
  to?: string | undefined;
  categoryId?: string | undefined;
  storeId?: string | undefined;
}

export interface ExpensePage extends Page<ExpenseView> {
  summary: { count: number; total: number };
}

type ExpenseDb = Pick<PrismaClient, 'expense' | 'expenseCategory'>;

const NEWEST_FIRST: Prisma.ExpenseOrderByWithRelationInput[] = [
  { expenseDate: 'desc' },
  { createdAt: 'desc' },
  { id: 'desc' },
];

export async function listExpenses(
  db: ExpenseDb,
  actor: Actor,
  { from, to, categoryId, storeId }: ExpenseFilters,
  page: PageRequest,
): Promise<ExpensePage> {
  assertOwner(actor);
  if (from && to && from > to) throw new RuleError('INVALID', RANGE_MESSAGE);
  const scope = { organizationId: actor.organizationId, isDeleted: false };
  const where: Prisma.ExpenseWhereInput = {
    ...scope,
    ...(categoryId ? { categoryId } : {}),
    ...(storeId ? { storeId: storeId === NO_STORE ? null : storeId } : {}),
    ...(from || to
      ? { expenseDate: { ...(from ? { gte: dateOf(from) } : {}), ...(to ? { lte: dateOf(to) } : {}) } }
      : {}),
  };
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.expense.findFirst({ where: { ...scope, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const [rows, totals] = await Promise.all([
    db.expense.findMany({
      where,
      select: expenseSelect,
      orderBy: NEWEST_FIRST,
      take: page.limit + (after ? 2 : 1),
      ...(after ? { cursor: { id: after } } : {}),
    }),
    db.expense.aggregate({ where, _count: { id: true }, _sum: { amount: true } }),
  ]);
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return {
    data: data.map(toView),
    nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null,
    summary: { count: totals._count.id, total: totals._sum.amount?.toNumber() ?? 0 },
  };
}

export type ExpenseCategoryStatus = 'active' | 'inactive' | 'all';

export interface ExpenseCategoryItem {
  id: string;
  name: string;
  isActive: boolean;
}

const ACTIVE: Record<ExpenseCategoryStatus, boolean | undefined> = { active: true, inactive: false, all: undefined };

export async function listExpenseCategories(
  db: ExpenseDb,
  actor: Actor,
  { status = 'active' }: { status?: ExpenseCategoryStatus | undefined },
  page: PageRequest,
): Promise<Page<ExpenseCategoryItem>> {
  assertOwner(actor);
  let after: Prisma.ExpenseCategoryWhereInput = {};
  if (page.cursor) {
    const [name = '', id = ''] = decodeCursor(page.cursor, 2);
    if (!UUID.test(id)) throw new InvalidCursorError();
    after = { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
  }
  const rows = await db.expenseCategory.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false, isActive: ACTIVE[status], ...after },
    select: { id: true, name: true, isActive: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: page.limit + 1,
  });
  return toPage(rows, page, (row) => [row.name, row.id], (row) => row);
}
