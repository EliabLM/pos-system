import { CashMovementType, CashShiftStatus, PaymentType, Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { audit } from './audit.js';
import { SALE_NOT_FOUND_MESSAGE, saleScope } from './sale-queries.js';
import { NOT_CLOSED, SHIFT_IN_CLOSING_MESSAGE } from './shifts.js';
import { recordStockLines } from './stock.js';

/**
 * Anular una venta (GLOSSARY.md), shared by the web and the API (ADR 0002). It
 * is always the whole sale:
 * - the OWNER cancels any sale; an ADMIN only one of its store and of its own
 *   shift, not yet closed;
 * - every product goes back to stock;
 * - cash collected in open shifts leaves their efectivo esperado; cash collected
 *   in closed ones, which do not change (ADR 0001), goes out as a devolución of
 *   the open shift of whoever cancels. Abonos count like any other payment;
 * - a shift in closing is being counted: if the sale or any of its payments is
 *   of one, nobody cancels it.
 */
export const SALE_ALREADY_CANCELLED_MESSAGE = 'La venta ya está anulada';
export const CANCEL_CLOSED_SHIFT_MESSAGE = 'No puedes anular una venta de un turno cerrado. Pídeselo al propietario';
export const CANCEL_OTHER_SHIFT_MESSAGE = 'Solo puedes anular ventas de tu turno abierto';
export const REFUND_NEEDS_SHIFT_MESSAGE = 'Necesitas un turno abierto para registrar la devolución del efectivo';

/**
 * Cancels the sale inside the caller's transaction (`runIdempotent()` in the
 * API). Every rule is checked before the first write (ADR 0003).
 */
export async function cancelSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  saleId: string,
  { reason }: { reason?: string | undefined } = {},
): Promise<void> {
  const orgId = actor.organizationId;
  // First lock of the transaction: the sale row, as an abono takes it before
  // touching shifts. Same order venta → turnos, so a concurrent abono or
  // cancellation cannot deadlock with this one and the payments read below are
  // the final ones. The status and the notes are read already locked.
  const [sale] = await tx.$queryRaw<
    { storeId: string; shiftId: string; saleNumber: string; status: string; notes: string | null; total: string }[]
  >`
    SELECT "store_id"::text AS "storeId", "shift_id"::text AS "shiftId", "sale_number" AS "saleNumber",
           "status"::text AS "status", "notes", "total"::text AS "total"
    FROM "sales"
    WHERE "id" = ${saleId}::uuid AND "organization_id" = ${orgId}::uuid AND "is_deleted" = false
    FOR UPDATE`;
  if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  // The same sales the actor reads: an ADMIN only those of its store.
  const { storeId } = saleScope(actor);
  if (storeId && sale.storeId !== storeId) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  if (sale.status === 'CANCELLED') throw new RuleError('CONFLICT', SALE_ALREADY_CANCELLED_MESSAGE);

  // Lock, FOR SHARE and in one fixed order, every shift this reads: the sale's,
  // the ones its payments were collected in and the actor's own (where the
  // devolución goes). Closing a shift takes FOR UPDATE, so each waits for the
  // other: the rules and the devolución come from shifts that cannot change.
  const own = await tx.cashShift.findFirst({
    where: { organizationId: orgId, openedById: actor.userId, status: NOT_CLOSED },
    select: { id: true },
  });
  const payments = await tx.salePayment.findMany({
    where: { saleId, isDeleted: false },
    select: { amount: true, shiftId: true, paymentMethod: { select: { type: true } } },
  });
  const shiftIds = [
    ...new Set([sale.shiftId, ...payments.map((payment) => payment.shiftId), ...(own ? [own.id] : [])]),
  ].sort();
  const locked = await tx.$queryRaw<{ id: string; status: CashShiftStatus; openedById: string }[]>`
    SELECT "id", "status"::text AS "status", "opened_by_id"::text AS "openedById"
    FROM "cash_shifts"
    WHERE "id" = ANY(${shiftIds}::uuid[])
    ORDER BY "id"
    FOR SHARE`;
  const shiftById = new Map(locked.map((shift) => [shift.id, shift]));
  const statusOf = (shiftId: string) => shiftById.get(shiftId)?.status;
  const saleShift = shiftById.get(sale.shiftId);
  if (!saleShift) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);

  if (actor.role === 'ADMIN') {
    if (saleShift.status === CashShiftStatus.CLOSED) throw new RuleError('FORBIDDEN', CANCEL_CLOSED_SHIFT_MESSAGE);
    if (saleShift.openedById !== actor.userId) throw new RuleError('FORBIDDEN', CANCEL_OTHER_SHIFT_MESSAGE);
  }
  if ([sale.shiftId, ...payments.map((payment) => payment.shiftId)].some((id) => statusOf(id) === CashShiftStatus.CLOSING)) {
    throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  }

  const cash = payments.filter((payment) => payment.paymentMethod.type === PaymentType.CASH);
  const refund = cash
    .filter((payment) => statusOf(payment.shiftId) === CashShiftStatus.CLOSED)
    .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
  const ownStatus = own ? statusOf(own.id) : undefined;
  const refundShiftId = own && ownStatus === CashShiftStatus.OPEN ? own.id : null;
  // A sale of a closed shift is corrected from an open one, even with no cash to hand back.
  if ((saleShift.status === CashShiftStatus.CLOSED || refund.greaterThan(0)) && !refundShiftId) {
    throw new RuleError(
      'CONFLICT',
      ownStatus === CashShiftStatus.CLOSING ? SHIFT_IN_CLOSING_MESSAGE : REFUND_NEEDS_SHIFT_MESSAGE,
    );
  }

  const items = await tx.saleItem.findMany({
    where: { saleId, isDeleted: false },
    select: { productId: true, quantity: true },
  });

  // One single UPDATE: a closed shift's sale accepts only the move to CANCELLED (trigger).
  const now = new Date();
  await tx.sale.update({
    where: { id: saleId },
    data: {
      status: 'CANCELLED',
      cancelledAt: now,
      updatedAt: now,
      ...(reason ? { notes: `${sale.notes || ''}\nCANCELADO: ${reason}` } : {}),
    },
  });

  await audit(tx, actor, 'sale.cancelled', {
    targetType: 'sale',
    targetId: saleId,
    storeId: sale.storeId,
    oldValues: { status: sale.status },
    newValues: { status: 'CANCELLED', saleNumber: sale.saleNumber, total: Number(sale.total), reason: reason || null },
  });

  if (refundShiftId && refund.greaterThan(0)) {
    await tx.cashMovement.create({
      data: {
        organizationId: orgId,
        shiftId: refundShiftId,
        type: CashMovementType.REFUND,
        amount: refund,
        reason: `Devolución de la venta ${sale.saleNumber}`,
        createdById: actor.userId,
        saleId,
      },
    });
  }

  await recordStockLines(
    tx,
    actor,
    items.map((item) => ({
      productId: item.productId,
      storeId: sale.storeId,
      type: 'IN' as const,
      quantity: item.quantity,
      reason: `Cancelación de venta ${sale.saleNumber}`,
      reference: saleId,
    })),
  );
}
