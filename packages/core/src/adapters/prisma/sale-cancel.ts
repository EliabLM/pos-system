import { CashMovementType, CashShiftStatus, PaymentType, Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { audit, auditChanges, auditValues } from './audit.js';
import { assertAccountNotRemoved } from './removed-account.js';
import { SALE_NOT_FOUND_MESSAGE, saleScope } from './sale-queries.js';
import { NOT_CLOSED, SHIFT_IN_CLOSING_MESSAGE } from './shifts.js';
import { recordStockLines } from './stock.js';

export const SALE_ALREADY_CANCELLED_MESSAGE = 'La venta ya está anulada';
export const CANCEL_CLOSED_SHIFT_MESSAGE = 'No puedes anular una venta de un turno cerrado. Pídeselo al propietario';
export const CANCEL_OTHER_SHIFT_MESSAGE = 'Solo puedes anular ventas de tu turno abierto';
export const REFUND_NEEDS_SHIFT_MESSAGE = 'Necesitas un turno abierto para registrar la devolución del efectivo';

export async function cancelSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  saleId: string,
  { reason }: { reason?: string | undefined } = {},
): Promise<void> {
  const orgId = actor.organizationId;
  await assertAccountNotRemoved(tx, actor.userId);
  const [sale] = await tx.$queryRaw<
    { storeId: string; shiftId: string; saleNumber: string; status: string; notes: string | null; total: string }[]
  >`
    SELECT "store_id"::text AS "storeId", "shift_id"::text AS "shiftId", "sale_number" AS "saleNumber",
           "status"::text AS "status", "notes", "total"::text AS "total"
    FROM "sales"
    WHERE "id" = ${saleId}::uuid AND "organization_id" = ${orgId}::uuid AND "is_deleted" = false
    FOR UPDATE`;
  if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  const { storeId } = saleScope(actor);
  if (storeId && sale.storeId !== storeId) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  if (sale.status === 'CANCELLED') throw new RuleError('CONFLICT', SALE_ALREADY_CANCELLED_MESSAGE);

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

  const now = new Date();
  const notes = reason ? `${sale.notes || ''}\nCANCELADO: ${reason}` : sale.notes;
  await tx.sale.update({
    where: { id: saleId },
    data: { status: 'CANCELLED', cancelledAt: now, updatedAt: now, notes },
  });

  const changes = auditChanges(
    { status: sale.status, cancelledAt: null, notes: sale.notes },
    { status: 'CANCELLED', cancelledAt: now, notes },
  );
  await audit(tx, actor, 'sale.cancelled', {
    targetType: 'sale',
    targetId: saleId,
    storeId: sale.storeId,
    oldValues: changes?.oldValues ?? {},
    newValues: { ...changes?.newValues, reason: reason || null },
  });

  if (refundShiftId && refund.greaterThan(0)) {
    const movement = await tx.cashMovement.create({
      data: {
        organizationId: orgId,
        shiftId: refundShiftId,
        type: CashMovementType.REFUND,
        amount: refund,
        reason: `Devolución de la venta ${sale.saleNumber}`,
        createdById: actor.userId,
        saleId,
      },
      select: { id: true, shiftId: true, type: true, amount: true, reason: true, shift: { select: { cashRegisterId: true, cashRegister: { select: { storeId: true } } } } },
    });
    await audit(tx, actor, 'cash_movement.created', {
      targetType: 'cash_movement',
      targetId: movement.id,
      storeId: movement.shift.cashRegister.storeId,
      newValues: auditValues({
        shiftId: movement.shiftId,
        cashRegisterId: movement.shift.cashRegisterId,
        type: movement.type,
        amount: movement.amount,
        reason: movement.reason,
        saleId,
      }),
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
