import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { amountInCents } from '../../domain/money-amount.js';
import { assertOwner } from '../../domain/owner-only.js';
import { dueStateOf, receivableName, type DueState, type ReceivableCustomer } from '../../domain/receivable-figures.js';
import { audit, auditChanges } from './audit.js';
import { createCustomer, type NewCustomer } from './customers.js';
import { saleScope } from './sale-queries.js';

export const CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE = 'Saldo inicial no encontrado';
export const OPENING_BALANCE_CUSTOMER_MISSING_MESSAGE = 'El cliente no existe';
export const OPENING_BALANCE_STORE_MISSING_MESSAGE = 'La tienda no existe';
export const OPENING_BALANCE_DUE_DATE_MESSAGE = 'La fecha de vencimiento no es válida';
export const OPENING_BALANCE_ONE_CUSTOMER_MESSAGE = 'Escoge un cliente o crea uno nuevo, no las dos cosas';
export const OPENING_BALANCE_NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NewOpeningBalanceCustomer = Pick<NewCustomer, 'firstName' | 'lastName' | 'document' | 'documentType' | 'phone'>;

export interface NewCustomerOpeningBalance {
  customerId?: string | undefined;
  customer?: NewOpeningBalanceCustomer | undefined;
  storeId: string;
  amount: number;
  dueDate: string;
  notes?: string | null | undefined;
}

export interface CustomerOpeningBalanceChanges {
  customerId?: string | undefined;
  storeId?: string | undefined;
  amount?: number | undefined;
  dueDate?: string | undefined;
  notes?: string | null | undefined;
}

const CUSTOMER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  document: true,
  documentType: true,
  phone: true,
  isActive: true,
} satisfies Prisma.CustomerSelect;

const detailSelect = {
  id: true,
  amount: true,
  dueDate: true,
  notes: true,
  createdAt: true,
  customer: { select: CUSTOMER_SELECT },
  store: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.CustomerOpeningBalanceSelect;

export interface CustomerOpeningBalancePayment {
  id: string;
  paymentDate: Date;
  amount: number;
  paymentMethod: { id: string; name: string; type: string };
}

export interface CustomerOpeningBalanceDetail {
  id: string;
  customer: ReceivableCustomer;
  store: { id: string; name: string };
  amount: number;
  paid: number;
  balance: number;
  dueDate: string;
  state: DueState;
  notes: string | null;
  createdAt: Date;
  createdBy: { id: string; name: string };
  payments: CustomerOpeningBalancePayment[];
  canChange: boolean;
}

export interface ReceivableOpeningBalanceLine {
  kind: 'OPENING_BALANCE';
  openingBalanceId: string;
  customer: ReceivableCustomer;
  store: { id: string; name: string };
  total: number;
  paid: number;
  balance: number;
  dueDate: string;
  date: string;
}

type ReadDb = Pick<PrismaClient, 'customerOpeningBalance'>;

function dueDayOf(value: string): string {
  if (!isBusinessDay(value) || new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value) {
    throw new RuleError('INVALID', OPENING_BALANCE_DUE_DATE_MESSAGE);
  }
  return value;
}

const dueDateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

const dayOfDate = (date: Date) => date.toISOString().slice(0, 10);

const notesOf = (notes: string | null | undefined) => notes?.trim() || null;

async function customerOf(tx: Prisma.TransactionClient, organizationId: string, id: string) {
  const customer = UUID.test(id)
    ? await tx.customer.findFirst({ where: { id, organizationId, isDeleted: false }, select: { id: true } })
    : null;
  if (!customer) throw new RuleError('INVALID', OPENING_BALANCE_CUSTOMER_MISSING_MESSAGE);
  return customer.id;
}

async function storeOf(tx: Prisma.TransactionClient, organizationId: string, id: string) {
  const store = UUID.test(id)
    ? await tx.store.findFirst({ where: { id, organizationId, isDeleted: false }, select: { id: true } })
    : null;
  if (!store) throw new RuleError('INVALID', OPENING_BALANCE_STORE_MISSING_MESSAGE);
  return store.id;
}

const toDetail = (
  row: Prisma.CustomerOpeningBalanceGetPayload<{ select: typeof detailSelect }>,
  actor: Actor,
  now: Date,
): CustomerOpeningBalanceDetail => {
  const amount = row.amount.toNumber();
  const dueDate = dayOfDate(row.dueDate);
  return {
    id: row.id,
    customer: row.customer,
    store: row.store,
    amount,
    paid: 0,
    balance: amount,
    dueDate,
    state: dueStateOf(dueDate, now),
    notes: row.notes,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    payments: [],
    canChange: actor.role === 'OWNER',
  };
};

export async function getCustomerOpeningBalance(
  db: ReadDb,
  actor: Actor,
  id: string,
  now: Date = new Date(),
): Promise<CustomerOpeningBalanceDetail> {
  const scope = saleScope(actor);
  const row = UUID.test(id)
    ? await db.customerOpeningBalance.findFirst({ where: { id, ...scope, isDeleted: false }, select: detailSelect })
    : null;
  if (!row) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  return toDetail(row, actor, now);
}

export async function loadReceivableOpeningBalances(
  db: ReadDb,
  scope: { organizationId: string; storeId?: string; customerId?: string | null },
): Promise<ReceivableOpeningBalanceLine[]> {
  if (scope.customerId === null) return [];
  const rows = await db.customerOpeningBalance.findMany({
    where: { ...scope, customerId: scope.customerId, isDeleted: false },
    select: {
      id: true,
      amount: true,
      dueDate: true,
      createdAt: true,
      customer: { select: CUSTOMER_SELECT },
      store: { select: { id: true, name: true } },
    },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map((row) => {
    const amount = row.amount.toNumber();
    return {
      kind: 'OPENING_BALANCE',
      openingBalanceId: row.id,
      customer: row.customer,
      store: row.store,
      total: amount,
      paid: 0,
      balance: amount,
      dueDate: dayOfDate(row.dueDate),
      date: businessDayKey(row.createdAt),
    };
  });
}

const auditValues = async (
  tx: Prisma.TransactionClient,
  values: { customerId: string; storeId: string; amount: number; dueDate: string; notes: string | null },
) => {
  const customer = await tx.customer.findUnique({ where: { id: values.customerId }, select: { firstName: true, lastName: true } });
  return { ...values, customer: receivableName(customer) };
};

export async function createCustomerOpeningBalance(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: NewCustomerOpeningBalance,
): Promise<string> {
  assertOwner(actor);
  const { organizationId } = actor;
  if ((input.customerId === undefined) === (input.customer === undefined)) {
    throw new RuleError('INVALID', OPENING_BALANCE_ONE_CUSTOMER_MESSAGE);
  }
  const cents = amountInCents(input.amount);
  const dueDate = dueDayOf(input.dueDate);
  const storeId = await storeOf(tx, organizationId, input.storeId);
  const customerId = input.customer
    ? (await createCustomer(tx, actor, input.customer)).id
    : await customerOf(tx, organizationId, input.customerId ?? '');
  const notes = notesOf(input.notes);

  const row = await tx.customerOpeningBalance.create({
    data: { organizationId, customerId, storeId, amount: cents / 100, dueDate: dueDateOf(dueDate), notes, createdById: actor.userId },
    select: { id: true },
  });
  await audit(tx, actor, 'customer_opening_balance.created', {
    targetType: 'customer_opening_balance',
    targetId: row.id,
    storeId,
    newValues: await auditValues(tx, { customerId, storeId, amount: cents / 100, dueDate, notes }),
  });
  return row.id;
}

interface LockedBalance {
  id: string;
  customer_id: string;
  store_id: string;
  amount: { toString(): string };
  due_date: Date;
  notes: string | null;
}

async function lockBalance(tx: Prisma.TransactionClient, organizationId: string, id: string): Promise<LockedBalance> {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  const [row] = await tx.$queryRaw<LockedBalance[]>`
    SELECT id::text AS id, customer_id::text AS customer_id, store_id::text AS store_id, amount, due_date, notes
    FROM customer_opening_balances
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  return row;
}

const currentValues = (row: LockedBalance) => ({
  customerId: row.customer_id,
  storeId: row.store_id,
  amount: Number(row.amount.toString()),
  dueDate: dayOfDate(row.due_date),
  notes: row.notes,
});

export async function updateCustomerOpeningBalance(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  changes: CustomerOpeningBalanceChanges,
): Promise<void> {
  assertOwner(actor);
  const { organizationId } = actor;
  if (Object.values(changes).every((value) => value === undefined)) {
    throw new RuleError('INVALID', OPENING_BALANCE_NO_CHANGES_MESSAGE);
  }
  const row = await lockBalance(tx, organizationId, id);
  const before = currentValues(row);
  const after = {
    customerId:
      changes.customerId === undefined || changes.customerId === before.customerId
        ? before.customerId
        : await customerOf(tx, organizationId, changes.customerId),
    storeId:
      changes.storeId === undefined || changes.storeId === before.storeId
        ? before.storeId
        : await storeOf(tx, organizationId, changes.storeId),
    amount: changes.amount === undefined ? before.amount : amountInCents(changes.amount) / 100,
    dueDate: changes.dueDate === undefined ? before.dueDate : dueDayOf(changes.dueDate),
    notes: changes.notes === undefined ? before.notes : notesOf(changes.notes),
  };
  const diff = auditChanges(before, after);
  if (!diff) return;
  await tx.customerOpeningBalance.update({
    where: { id: row.id },
    data: { ...after, dueDate: dueDateOf(after.dueDate) },
  });
  await audit(tx, actor, 'customer_opening_balance.updated', {
    targetType: 'customer_opening_balance',
    targetId: row.id,
    storeId: after.storeId,
    oldValues: { ...diff.oldValues, customer: (await auditValues(tx, before)).customer },
    newValues: diff.newValues,
  });
}

export async function deleteCustomerOpeningBalance(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const row = await lockBalance(tx, actor.organizationId, id);
  await tx.customerOpeningBalance.update({ where: { id: row.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'customer_opening_balance.deleted', {
    targetType: 'customer_opening_balance',
    targetId: row.id,
    storeId: row.store_id,
    oldValues: await auditValues(tx, currentValues(row)),
  });
}
