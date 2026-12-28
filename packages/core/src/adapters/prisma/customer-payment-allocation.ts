import { randomUUID } from 'node:crypto';
import { CashShiftStatus, PaymentType, type Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { amountInCents } from '../../domain/money-amount.js';
import {
  allocateReceivable,
  receivableTotal,
  sameReceivableAllocation,
  type ReceivableAllocationLine,
} from '../../domain/receivable-allocation.js';
import { dueStateOf, type DueState } from '../../domain/receivable-figures.js';
import { loadReceivableDebts, type ReceivableLine } from './accounts-receivable.js';
import { audit, auditValues } from './audit.js';
import { RECEIVABLE_CUSTOMER_NOT_FOUND_MESSAGE } from './customer-account.js';
import { lockOpeningBalance } from './opening-balance-payments.js';
import {
  CREDIT_ABONO_MESSAGE,
  INVALID_METHOD_MESSAGE,
  lockSale,
  NO_SHIFT_FOR_ABONO_MESSAGE,
  NO_SHIFT_FOR_CASH_ABONO_MESSAGE,
} from './sale-payments.js';
import { AS_CREDIT, saleScope } from './sale-queries.js';
import { lockOwnShift } from './shift-close.js';
import { SHIFT_IN_CLOSING_MESSAGE, toMoney } from './shifts.js';

export const CUSTOMER_OWES_NOTHING_MESSAGE = 'Este cliente no debe nada';
export const ABONO_ALLOCATION_CHANGED_MESSAGE =
  'El reparto cambió: alguien registró otro abono mientras tanto. No se guardó nada: revisa cómo queda y confirma';
export const ABONO_ALLOCATION_MISMATCH_MESSAGE = 'El reparto no suma el monto del abono';

const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
export const overCustomerBalanceMessage = (cents: number) => `El abono supera lo que debe el cliente: ${pesos(cents)}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Db = Pick<PrismaClient, 'sale' | 'store' | 'customer' | 'customerOpeningBalance'>;

export type ReceivableKind = ReceivableLine['kind'];

export interface ReceivableAllocationPreviewLine extends ReceivableAllocationLine {
  kind: ReceivableKind;
  saleId: string | null;
  saleNumber: string | null;
  openingBalanceId: string | null;
  saleDate: string;
  dueDate: string | null;
  state: DueState;
  store: { id: string; name: string };
}

export interface CustomerPaymentPreview {
  customerId: string;
  amount: number;
  balance: number;
  store: { id: string; name: string } | null;
  lines: ReceivableAllocationPreviewLine[];
}

export interface SplitAbonoInput {
  amount: number;
  paymentMethodId: string;
  reference?: string | null | undefined;
  notes?: string | null | undefined;
  allocation: { saleId?: string | undefined; openingBalanceId?: string | undefined; amount: number }[];
}

export interface RecordedSplitAbono {
  allocationId: string | null;
  customerId: string;
  amount: number;
  balance: number;
  payments: {
    id: string;
    kind: ReceivableKind;
    saleId: string | null;
    saleNumber: string | null;
    openingBalanceId: string | null;
    amount: number;
    remaining: number;
  }[];
}

async function findCustomer(db: Pick<PrismaClient, 'customer'>, organizationId: string, customerId: string): Promise<string> {
  const customer = UUID.test(customerId)
    ? await db.customer.findFirst({ where: { id: customerId, organizationId, isDeleted: false }, select: { id: true } })
    : null;
  if (!customer) throw new RuleError('NOT_FOUND', RECEIVABLE_CUSTOMER_NOT_FOUND_MESSAGE);
  return customer.id;
}

async function scopeStore(db: Pick<PrismaClient, 'store'>, actor: Actor, storeId: string | undefined) {
  if (!storeId) return null;
  return db.store.findFirst({ where: { id: storeId, organizationId: actor.organizationId, isDeleted: false }, select: { id: true, name: true } });
}

const keyOf = (line: ReceivableLine) => (line.kind === 'SALE' ? `S:${line.saleId}` : `O:${line.openingBalanceId}`);

const keyOfRequest = (line: SplitAbonoInput['allocation'][number]) =>
  line.saleId && !line.openingBalanceId ? `S:${line.saleId}` : line.openingBalanceId && !line.saleId ? `O:${line.openingBalanceId}` : '';

function allocationOf(debts: ReceivableLine[], cents: number, now: Date) {
  const allocatable = debts.map((debt) => ({
    id: keyOf(debt),
    balance: debt.balance,
    dueDate: debt.dueDate,
    date: debt.kind === 'SALE' ? debt.saleAt : debt.createdAt,
  }));
  const balanceCents = Math.round(receivableTotal(allocatable) * 100);
  const byKey = new Map(debts.map((debt) => [keyOf(debt), debt]));
  const lines = allocateReceivable(allocatable, Math.min(cents, balanceCents) / 100).flatMap((line) => {
    const debt = byKey.get(line.id);
    if (!debt) return [];
    return [
      {
        ...line,
        kind: debt.kind,
        saleId: debt.kind === 'SALE' ? debt.saleId : null,
        saleNumber: debt.kind === 'SALE' ? debt.saleNumber : null,
        openingBalanceId: debt.kind === 'OPENING_BALANCE' ? debt.openingBalanceId : null,
        saleDate: debt.date,
        dueDate: debt.dueDate,
        state: dueStateOf(debt.dueDate, now),
        store: debt.store,
      },
    ];
  });
  return { balanceCents, lines };
}

export async function previewCustomerPayment(
  db: Db,
  actor: Actor,
  customerId: string,
  amount: number,
  now: Date = new Date(),
): Promise<CustomerPaymentPreview> {
  const scope = saleScope(actor);
  const id = await findCustomer(db, actor.organizationId, customerId);
  const cents = amountInCents(amount);
  const debts = await loadReceivableDebts(db, { ...scope, customerId: id });
  const { balanceCents, lines } = allocationOf(debts, cents, now);
  return { customerId: id, amount: cents / 100, balance: balanceCents / 100, store: await scopeStore(db, actor, scope.storeId), lines };
}

export async function recordCustomerPayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  customerId: string,
  input: SplitAbonoInput,
  now: Date = new Date(),
): Promise<RecordedSplitAbono> {
  const scope = saleScope(actor);
  const { organizationId } = actor;
  const id = await findCustomer(tx, organizationId, customerId);
  const cents = amountInCents(input.amount);
  const expectedCents = input.allocation.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  if (expectedCents !== cents) throw new RuleError('INVALID', ABONO_ALLOCATION_MISMATCH_MESSAGE);

  const method = await tx.paymentMethod.findFirst({
    where: { id: input.paymentMethodId, organizationId, isDeleted: false, isActive: true },
    select: { id: true, type: true },
  });
  if (!method) throw new RuleError('INVALID', INVALID_METHOD_MESSAGE);
  if (method.type === PaymentType.CREDIT) throw new RuleError('INVALID', CREDIT_ABONO_MESSAGE);

  const owed = await tx.sale.findMany({
    where: { ...scope, customerId: id, isDeleted: false, status: { in: AS_CREDIT } },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  for (const sale of owed) await lockSale(tx, organizationId, sale.id);
  const openingBalances = await tx.customerOpeningBalance.findMany({
    where: { ...scope, customerId: id, isDeleted: false },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  for (const balance of openingBalances) await lockOpeningBalance(tx, organizationId, balance.id);

  const shift = await lockOwnShift(tx, actor);
  if (shift?.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  if (!shift) {
    throw new RuleError('CONFLICT', method.type === PaymentType.CASH ? NO_SHIFT_FOR_CASH_ABONO_MESSAGE : NO_SHIFT_FOR_ABONO_MESSAGE);
  }

  const debts = await loadReceivableDebts(tx, { ...scope, customerId: id });
  const { balanceCents, lines } = allocationOf(debts, cents, now);
  if (balanceCents === 0) throw new RuleError('INVALID', CUSTOMER_OWES_NOTHING_MESSAGE);
  if (cents > balanceCents) throw new RuleError('INVALID', overCustomerBalanceMessage(balanceCents));
  const expected = input.allocation.map((line) => ({ id: keyOfRequest(line), amount: line.amount }));
  if (!sameReceivableAllocation(lines, expected)) throw new RuleError('CONFLICT', ABONO_ALLOCATION_CHANGED_MESSAGE);

  const paying = lines.filter((line) => Math.round(line.amount * 100) > 0);
  const allocationId = paying.length > 1 ? randomUUID() : null;
  const notes = input.notes?.trim() || null;
  const reference = input.reference?.trim() || null;
  const paymentDate = now;
  const payments: RecordedSplitAbono['payments'] = [];
  for (const line of paying) {
    const data = {
      ...(line.saleId ? { saleId: line.saleId } : { customerOpeningBalanceId: line.openingBalanceId }),
      shiftId: shift.id,
      paymentMethodId: method.id,
      amount: toMoney(line.amount),
      reference,
      notes,
      paymentDate,
    };
    const payment = await tx.salePayment.create({ data: { ...data, allocationId }, select: { id: true } });
    await audit(tx, actor, 'sale_payment.created', {
      targetType: 'sale_payment',
      targetId: payment.id,
      storeId: line.store.id,
      newValues: auditValues({ ...data, cashRegisterId: shift.cashRegisterId, ...(allocationId ? { allocationId } : {}) }),
    });
    if (line.saleId && Math.round(line.remaining * 100) === 0) {
      await tx.sale.update({ where: { id: line.saleId }, data: { status: 'PAID', paidDate: now } });
    }
    payments.push({
      id: payment.id,
      kind: line.kind,
      saleId: line.saleId,
      saleNumber: line.saleNumber,
      openingBalanceId: line.openingBalanceId,
      amount: line.amount,
      remaining: line.remaining,
    });
  }
  return { allocationId, customerId: id, amount: cents / 100, balance: (balanceCents - cents) / 100, payments };
}
