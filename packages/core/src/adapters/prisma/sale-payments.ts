import { CashShiftStatus, PaymentType, type Prisma, type SaleStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertPaymentStore } from '../../domain/sale-access.js';
import { COLLECTED_PAYMENT, SALE_NOT_FOUND_MESSAGE } from './sale-queries.js';
import { lockOwnShift } from './shift-close.js';
import { SHIFT_IN_CLOSING_MESSAGE, toMoney } from './shifts.js';

/**
 * Abonos (GLOSSARY.md), shared by the web and the API (ADR 0002):
 * - an ADMIN only works with the sales of its assigned store; the OWNER, with any;
 * - an abono needs an open shift of whoever records it and counts there, where
 *   the money enters, even if the sale belongs to another shift;
 * - it never exceeds the saldo por cobrar, never with the «Crédito» method and
 *   never on a cancelled sale; the abono that completes it leaves the sale paid;
 * - an older payment with the «Crédito» method is not edited;
 * - it is edited or deleted only while its shift is open (a closed one never
 *   changes, ADR 0001), and an ADMIN only in its own;
 * - no change leaves something to collect on a sale without a due date, which
 *   would never be vencida: such a sale is undone by cancelling it.
 *
 * They run inside the caller's transaction (`runIdempotent()` in the API) and
 * read everything before their first write (ADR 0003).
 */
export const INVALID_METHOD_MESSAGE = 'Método de pago no válido';
export const CREDIT_ABONO_MESSAGE = 'El medio de pago Crédito ya no se usa: elige con qué pagó el cliente';
export const CANCELLED_SALE_ABONO_MESSAGE = 'No se puede abonar a una venta anulada';
export const NO_SHIFT_FOR_ABONO_MESSAGE = 'No tienes un turno abierto. Abre un turno para registrar abonos';
export const NO_SHIFT_FOR_CASH_ABONO_MESSAGE =
  'Un abono en efectivo exige un turno abierto. Abre un turno para registrarlo';
export const AMOUNT_NOT_POSITIVE_MESSAGE = 'El monto del abono debe ser mayor que cero';
export const PAYMENT_NOT_FOUND_MESSAGE = 'Abono no encontrado';
export const PAYMENT_CLOSED_SHIFT_MESSAGE =
  'El abono pertenece a un turno cerrado y no se puede modificar. Registra la corrección en tu turno abierto';
export const PAYMENT_OTHER_SHIFT_MESSAGE = 'Solo puedes modificar los abonos de tu propio turno abierto';
export const CANCELLED_SALE_PAYMENT_MESSAGE = 'No se pueden modificar los abonos de una venta anulada';
export const CREDIT_PAYMENT_EDIT_MESSAGE = 'El medio de pago Crédito ya no se usa: ese pago no se puede editar';
export const NO_DUE_DATE_BALANCE_MESSAGE =
  'La venta no tiene fecha de vencimiento y quedaría con saldo por cobrar. Para deshacerla, anúlala';

export const overBalanceMessage = (balance: Prisma.Decimal) =>
  `El abono supera el saldo por cobrar de $ ${balance.toNumber().toLocaleString('es-CO')}`;

export interface AbonoInput {
  paymentMethodId: string;
  /** Greater than zero. */
  amount: number;
  reference?: string | null | undefined;
  notes?: string | null | undefined;
  /** Without it, now. */
  paymentDate?: Date | undefined;
}

/** What may change of an abono; what is left out stays. */
export interface AbonoChange {
  amount?: number | undefined;
  reference?: string | null | undefined;
  notes?: string | null | undefined;
  paymentDate?: Date | undefined;
}

/** Which abono and, from where the entry knows it, of which sale. */
export interface AbonoRef {
  paymentId: string;
  saleId?: string | undefined;
}

/** Locks the sale row for the rest of the transaction: whoever collects or cancels it takes it first. */
export async function lockSale(tx: Prisma.TransactionClient, organizationId: string, saleId: string): Promise<boolean> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "sales"
    WHERE "id" = ${saleId}::uuid AND "organization_id" = ${organizationId}::uuid
    FOR UPDATE`;
  return locked.length > 0;
}

/** What has been collected of a sale, without the abono `except`. */
async function collectedAmount(tx: Prisma.TransactionClient, saleId: string, except?: string) {
  const payments = await tx.salePayment.findMany({
    where: { saleId, ...COLLECTED_PAYMENT, ...(except ? { id: { not: except } } : {}) },
    select: { amount: true },
  });
  return payments.reduce((sum, payment) => sum.plus(payment.amount), toMoney(0));
}

/** Settlement state of the sale from what has been collected (abonos only touch status and paidDate). */
async function syncSaleStatus(
  tx: Prisma.TransactionClient,
  sale: { id: string; total: Prisma.Decimal; status: SaleStatus },
  collected: Prisma.Decimal,
) {
  if (sale.status === 'CANCELLED') return;
  const settled = collected.greaterThanOrEqualTo(sale.total);
  if (settled && sale.status !== 'PAID') {
    await tx.sale.update({ where: { id: sale.id }, data: { status: 'PAID', paidDate: new Date() } });
  } else if (!settled && sale.status === 'PAID') {
    await tx.sale.update({ where: { id: sale.id }, data: { status: 'PENDING', paidDate: null } });
  }
}

/**
 * A status set by hand (`updateSale` of the web) must agree with what has been
 * collected, as the one derived from the abonos does. Call it with the sale row
 * locked. Returns why the change is rejected, or null.
 */
export async function manualStatusDenial(
  tx: Prisma.TransactionClient,
  sale: { id: string; total: Prisma.Decimal; status: SaleStatus },
  next: SaleStatus,
): Promise<string | null> {
  // Its stock and money were already returned: bringing it back would not take them again.
  if (sale.status === 'CANCELLED') return 'Una venta anulada no puede cambiar de estado';
  const settled = (await collectedAmount(tx, sale.id)).greaterThanOrEqualTo(sale.total);
  if (next === 'PAID' && !settled) return 'La venta tiene saldo pendiente. Registra el abono y quedará pagada';
  if (next !== 'PAID' && settled) return 'La venta ya está cobrada. Corrige o elimina el pago para dejarla pendiente';
  return null;
}

/** Records an abono in the actor's open shift. */
export async function addSalePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  saleId: string,
  input: AbonoInput,
): Promise<{ id: string; saleId: string }> {
  const amount = toMoney(input.amount);
  if (!amount.greaterThan(0)) throw new RuleError('INVALID', AMOUNT_NOT_POSITIVE_MESSAGE);

  const found = await tx.sale.findFirst({
    where: { id: saleId, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true, storeId: true },
  });
  if (!found) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  assertPaymentStore(actor, found.storeId);

  const method = await tx.paymentMethod.findFirst({
    where: { id: input.paymentMethodId, organizationId: actor.organizationId, isDeleted: false, isActive: true },
    select: { id: true, type: true },
  });
  if (!method) throw new RuleError('INVALID', INVALID_METHOD_MESSAGE);
  if (method.type === PaymentType.CREDIT) throw new RuleError('INVALID', CREDIT_ABONO_MESSAGE);

  // Locked: two abonos at once cannot collect more than the balance.
  if (!(await lockSale(tx, actor.organizationId, found.id))) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  const sale = await tx.sale.findUniqueOrThrow({
    where: { id: found.id },
    select: { id: true, status: true, total: true },
  });
  if (sale.status === 'CANCELLED') throw new RuleError('INVALID', CANCELLED_SALE_ABONO_MESSAGE);

  // The money enters in the shift of whoever records it. Cash requires one; the
  // database requires it for every method (shift_id is NOT NULL).
  const shift = await lockOwnShift(tx, actor);
  if (shift?.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  if (!shift) {
    throw new RuleError(
      'CONFLICT',
      method.type === PaymentType.CASH ? NO_SHIFT_FOR_CASH_ABONO_MESSAGE : NO_SHIFT_FOR_ABONO_MESSAGE,
    );
  }

  const collected = await collectedAmount(tx, sale.id);
  const balance = sale.total.minus(collected);
  if (amount.greaterThan(balance)) throw new RuleError('INVALID', overBalanceMessage(balance));

  const payment = await tx.salePayment.create({
    data: {
      saleId: sale.id,
      shiftId: shift.id,
      paymentMethodId: method.id,
      amount,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      paymentDate: input.paymentDate ?? new Date(),
    },
    select: { id: true },
  });
  await syncSaleStatus(tx, sale, collected.plus(amount));
  return { id: payment.id, saleId: sale.id };
}

/**
 * The abono the actor is about to change, with its sale locked and read again, so
 * the checks are made against the same state the write sees.
 */
async function lockChangeablePayment(tx: Prisma.TransactionClient, actor: Actor, ref: AbonoRef) {
  const load = () =>
    tx.salePayment.findFirst({
      where: {
        id: ref.paymentId,
        ...(ref.saleId ? { saleId: ref.saleId } : {}),
        isDeleted: false,
        sale: { organizationId: actor.organizationId, isDeleted: false },
      },
      include: {
        shift: { select: { status: true, openedById: true } },
        sale: { select: { id: true, storeId: true, status: true, total: true, dueDate: true } },
        paymentMethod: { select: { type: true } },
      },
    });
  const found = await load();
  if (!found) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  assertPaymentStore(actor, found.sale.storeId);

  await lockSale(tx, actor.organizationId, found.sale.id);
  // A count of the payment's shift waits for this change, or this change sees it.
  await tx.$queryRaw`SELECT "id" FROM "cash_shifts" WHERE "id" = ${found.shiftId}::uuid FOR SHARE`;
  const payment = await load();
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);

  if (payment.shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  if (payment.shift.status !== CashShiftStatus.OPEN) throw new RuleError('CONFLICT', PAYMENT_CLOSED_SHIFT_MESSAGE);
  // Editing another person's abono would change that person's arqueo.
  if (actor.role === 'ADMIN' && payment.shift.openedById !== actor.userId) {
    throw new RuleError('FORBIDDEN', PAYMENT_OTHER_SHIFT_MESSAGE);
  }
  if (payment.sale.status === 'CANCELLED') throw new RuleError('INVALID', CANCELLED_SALE_PAYMENT_MESSAGE);
  return payment;
}

/** A sale left with something to collect needs a due date. */
function assertDueDateForBalance(sale: { total: Prisma.Decimal; dueDate: Date | null }, collected: Prisma.Decimal) {
  if (!sale.dueDate && collected.lessThan(sale.total)) throw new RuleError('INVALID', NO_DUE_DATE_BALANCE_MESSAGE);
}

export async function updateSalePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ref: AbonoRef,
  change: AbonoChange,
): Promise<{ id: string; saleId: string }> {
  const amount = change.amount === undefined ? undefined : toMoney(change.amount);
  if (amount && !amount.greaterThan(0)) throw new RuleError('INVALID', AMOUNT_NOT_POSITIVE_MESSAGE);

  const payment = await lockChangeablePayment(tx, actor, ref);
  if (payment.paymentMethod.type === PaymentType.CREDIT) throw new RuleError('INVALID', CREDIT_PAYMENT_EDIT_MESSAGE);
  const others = await collectedAmount(tx, payment.sale.id, payment.id);
  if (amount && others.plus(amount).greaterThan(payment.sale.total)) {
    throw new RuleError('INVALID', overBalanceMessage(payment.sale.total.minus(others)));
  }
  if (amount?.lessThan(payment.amount)) assertDueDateForBalance(payment.sale, others.plus(amount));

  await tx.salePayment.update({
    where: { id: payment.id },
    data: { amount, reference: change.reference, notes: change.notes, paymentDate: change.paymentDate },
  });
  await syncSaleStatus(tx, payment.sale, await collectedAmount(tx, payment.sale.id));
  return { id: payment.id, saleId: payment.sale.id };
}

/** Soft delete: what it had settled is owed again. */
export async function deleteSalePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ref: AbonoRef,
): Promise<{ id: string; saleId: string }> {
  const payment = await lockChangeablePayment(tx, actor, ref);
  assertDueDateForBalance(payment.sale, await collectedAmount(tx, payment.sale.id, payment.id));
  await tx.salePayment.update({ where: { id: payment.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await syncSaleStatus(tx, payment.sale, await collectedAmount(tx, payment.sale.id));
  return { id: payment.id, saleId: payment.sale.id };
}
