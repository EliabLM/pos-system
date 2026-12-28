import { CashShiftStatus, PaymentType, type Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { audit, auditChange, auditValues } from './audit.js';
import { CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE } from './customer-opening-balances.js';
import {
  AMOUNT_NOT_POSITIVE_MESSAGE,
  assertChangeableShift,
  CREDIT_ABONO_MESSAGE,
  CREDIT_PAYMENT_EDIT_MESSAGE,
  INVALID_METHOD_MESSAGE,
  NO_SHIFT_FOR_ABONO_MESSAGE,
  NO_SHIFT_FOR_CASH_ABONO_MESSAGE,
  overBalanceMessage,
  PAYMENT_NOT_FOUND_MESSAGE,
  type AbonoChange,
  type AbonoInput,
} from './sale-payments.js';
import { assertRecoveryDate, COLLECTED_PAYMENT, saleScope } from './sale-queries.js';
import { lockOwnShift } from './shift-close.js';
import { SHIFT_IN_CLOSING_MESSAGE, toMoney } from './shifts.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function lockOpeningBalance(
  tx: Prisma.TransactionClient,
  organizationId: string,
  id: string,
): Promise<{ id: string; amount: Prisma.Decimal } | null> {
  const [row] = await tx.$queryRaw<{ id: string; amount: Prisma.Decimal }[]>`
    SELECT id::text AS id, amount FROM customer_opening_balances
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  return row ? { id: row.id, amount: toMoney(row.amount) } : null;
}

async function collectedOn(tx: Prisma.TransactionClient, openingBalanceId: string, except?: string) {
  const payments = await tx.salePayment.findMany({
    where: { customerOpeningBalanceId: openingBalanceId, ...COLLECTED_PAYMENT, ...(except ? { id: { not: except } } : {}) },
    select: { amount: true },
  });
  return payments.reduce((sum, payment) => sum.plus(payment.amount), toMoney(0));
}

async function findVisible(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const found = UUID.test(id)
    ? await tx.customerOpeningBalance.findFirst({ where: { id, ...saleScope(actor), isDeleted: false }, select: { id: true, storeId: true } })
    : null;
  if (!found) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  return found;
}

export async function addOpeningBalancePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  openingBalanceId: string,
  input: AbonoInput,
): Promise<{ id: string; openingBalanceId: string }> {
  const amount = toMoney(input.amount);
  if (!amount.greaterThan(0)) throw new RuleError('INVALID', AMOUNT_NOT_POSITIVE_MESSAGE);
  await findVisible(tx, actor, openingBalanceId);

  const method = await tx.paymentMethod.findFirst({
    where: { id: input.paymentMethodId, organizationId: actor.organizationId, isDeleted: false, isActive: true },
    select: { id: true, type: true },
  });
  if (!method) throw new RuleError('INVALID', INVALID_METHOD_MESSAGE);
  if (method.type === PaymentType.CREDIT) throw new RuleError('INVALID', CREDIT_ABONO_MESSAGE);

  const balanceRow = await lockOpeningBalance(tx, actor.organizationId, openingBalanceId);
  if (!balanceRow) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  const found = await findVisible(tx, actor, openingBalanceId);
  await assertRecoveryDate(tx, { customerOpeningBalanceId: found.id }, { paymentDate: input.paymentDate });

  const shift = await lockOwnShift(tx, actor);
  if (shift?.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  if (!shift) {
    throw new RuleError('CONFLICT', method.type === PaymentType.CASH ? NO_SHIFT_FOR_CASH_ABONO_MESSAGE : NO_SHIFT_FOR_ABONO_MESSAGE);
  }

  const balance = balanceRow.amount.minus(await collectedOn(tx, found.id));
  if (amount.greaterThan(balance)) throw new RuleError('INVALID', overBalanceMessage(balance));

  const data = {
    customerOpeningBalanceId: found.id,
    shiftId: shift.id,
    paymentMethodId: method.id,
    amount,
    reference: input.reference ?? null,
    notes: input.notes ?? null,
    paymentDate: input.paymentDate ?? new Date(),
  };
  const payment = await tx.salePayment.create({ data, select: { id: true } });
  await audit(tx, actor, 'sale_payment.created', {
    targetType: 'sale_payment',
    targetId: payment.id,
    storeId: found.storeId,
    newValues: auditValues({ ...data, cashRegisterId: shift.cashRegisterId }),
  });
  return { id: payment.id, openingBalanceId: found.id };
}

export interface OpeningBalancePaymentRef {
  openingBalanceId: string;
  paymentId: string;
}

async function lockChangeablePayment(tx: Prisma.TransactionClient, actor: Actor, ref: OpeningBalancePaymentRef) {
  await findVisible(tx, actor, ref.openingBalanceId);
  const load = () =>
    UUID.test(ref.paymentId)
      ? tx.salePayment.findFirst({
          where: { id: ref.paymentId, customerOpeningBalanceId: ref.openingBalanceId, isDeleted: false },
          include: { shift: { select: { status: true, openedById: true } }, paymentMethod: { select: { type: true } } },
        })
      : Promise.resolve(null);
  const first = await load();
  if (!first) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);

  const balanceRow = await lockOpeningBalance(tx, actor.organizationId, ref.openingBalanceId);
  if (!balanceRow) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  const found = await findVisible(tx, actor, ref.openingBalanceId);
  await tx.$queryRaw`SELECT "id" FROM "cash_shifts" WHERE "id" = ${first.shiftId}::uuid FOR SHARE`;
  const payment = await load();
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  assertChangeableShift(actor, payment.shift);
  return { payment, storeId: found.storeId, total: balanceRow.amount };
}

export async function updateOpeningBalancePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ref: OpeningBalancePaymentRef,
  change: AbonoChange,
): Promise<void> {
  const amount = change.amount === undefined ? undefined : toMoney(change.amount);
  if (amount && !amount.greaterThan(0)) throw new RuleError('INVALID', AMOUNT_NOT_POSITIVE_MESSAGE);
  const { payment, storeId, total } = await lockChangeablePayment(tx, actor, ref);
  if (payment.paymentMethod.type === PaymentType.CREDIT) throw new RuleError('INVALID', CREDIT_PAYMENT_EDIT_MESSAGE);
  await assertRecoveryDate(
    tx,
    { customerOpeningBalanceId: ref.openingBalanceId },
    { paymentDate: change.paymentDate, createdAt: payment.createdAt },
  );
  const others = await collectedOn(tx, ref.openingBalanceId, payment.id);
  if (amount && others.plus(amount).greaterThan(total)) throw new RuleError('INVALID', overBalanceMessage(total.minus(others)));

  const updated = await tx.salePayment.update({
    where: { id: payment.id },
    data: { amount, reference: change.reference, notes: change.notes, paymentDate: change.paymentDate },
    select: { amount: true, reference: true, notes: true, paymentDate: true },
  });
  await auditChange(
    tx,
    actor,
    'sale_payment.updated',
    { targetType: 'sale_payment', targetId: payment.id, storeId },
    { amount: payment.amount, reference: payment.reference, notes: payment.notes, paymentDate: payment.paymentDate },
    updated,
  );
}

export async function deleteOpeningBalancePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ref: OpeningBalancePaymentRef,
): Promise<void> {
  const { payment, storeId } = await lockChangeablePayment(tx, actor, ref);
  await tx.salePayment.update({ where: { id: payment.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'sale_payment.deleted', {
    targetType: 'sale_payment',
    targetId: payment.id,
    storeId,
    oldValues: auditValues({
      customerOpeningBalanceId: payment.customerOpeningBalanceId,
      shiftId: payment.shiftId,
      paymentMethodId: payment.paymentMethodId,
      amount: payment.amount,
      reference: payment.reference,
      notes: payment.notes,
      paymentDate: payment.paymentDate,
    }),
  });
}
