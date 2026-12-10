import {
  CashMovementType,
  CashShiftStatus,
  PaymentType,
  Prisma,
  PrismaClient,
  Sale,
} from '@pos/core/prisma/client';
import { ActionResponse, CreateSaleResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { audit } from '@pos/core/audit';
import { NOT_CLOSED, SHIFT_IN_CLOSING_MESSAGE } from '@pos/core/shifts';
import { RuleError, type RuleErrorKind } from '@pos/core/errors';
import { createSale } from '@pos/core/sales';
import { InsufficientStockError } from '@pos/core/stock';
import { recordStockMovement, StockMovementError } from '../stock-movement/record-stock-movement';
import { sumAmounts } from './sale-totals';
import { saleInclude } from './sale.include';
import { createSaleInputSchema, idSchema, type CreateSaleInput } from './sale.schemas';

/**
 * Registro y anulación de ventas para un actor ya autorizado. NO son server
 * actions: `createSale`/`cancelSale` resuelven el actor de la sesión y llaman
 * aquí con el cliente de Prisma compartido. Recibir el cliente permite probar
 * contra PostgreSQL real sin la sesión de Next.
 */

const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;
const saleNotFound = () =>
  ({ status: 404, message: 'Venta no encontrada', data: null }) as const;

const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 };

/** The shift that would take or give back the cash is in closing: its count is fixed. */
class ShiftInClosingError extends Error {}
const inClosing = () => ({ status: 409, message: SHIFT_IN_CLOSING_MESSAGE, data: null }) as const;

/** A simultaneous cancellation got there first. */
class SaleAlreadyCancelledError extends Error {}

/** The sale or its shift disappeared between the first read and the locks. */
class SaleNotFoundError extends Error {}

/** An ADMIN cannot cancel: the sale's shift is closed (rechecked under lock). */
class AdminShiftClosedError extends Error {}

/** An ADMIN cannot cancel: the sale's shift is not the actor's. */
class AdminNotOwnShiftError extends Error {}

/** The refund needs an OPEN shift of the actor to land in. */
class RefundShiftNotOpenError extends Error {}

/** Status of a rule of the core in an `ActionResponse`: invalid input is a 400 here. */
const RULE_STATUS: Record<RuleErrorKind, 400 | 403 | 404 | 409> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  INVALID: 400,
};

/** Creates the sale with the core (`@pos/core/sales`), which holds every rule. */
export const createSaleForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: CreateSaleInput
): Promise<CreateSaleResponse<Sale | null>> => {
  const parsed = createSaleInputSchema.safeParse(input);
  if (!parsed.success) {
    return invalidInput(parsed.error.issues[0]?.message ?? 'Datos de venta inválidos');
  }
  const { saleData, saleItems, salePayments } = parsed.data;
  try {
    const newSale = await db.$transaction(async (tx) => {
      const { id } = await createSale(tx, actor, {
        storeId: saleData.storeId,
        sellerId: saleData.sellerId,
        customerId: saleData.customerId,
        status: saleData.status,
        saleDate: saleData.saleDate,
        dueDate: saleData.dueDate,
        notes: saleData.notes,
        items: saleItems,
        payments: salePayments ?? [],
      });
      return tx.sale.findUnique({ where: { id }, include: saleInclude });
    }, TRANSACTION_OPTIONS);
    return { status: 201, message: 'Venta creada exitosamente', data: newSale };
  } catch (error) {
    // The web keeps answering a 400 with what is missing, as before (#230).
    if (error instanceof InsufficientStockError) {
      return { ...invalidInput(error.message), stockShortages: error.shortages };
    }
    if (error instanceof RuleError) return { status: RULE_STATUS[error.kind], message: error.message, data: null };
    console.error('Error creating sale:', error);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return { status: 409, message: 'Ya existe una venta con ese número', data: null };
      }
      if (error.code === 'P2003') {
        return invalidInput('Una de las referencias especificadas no existe');
      }
    }
    return internalError();
  }
};

export const cancelSaleForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleId: string,
  reason?: string
): Promise<ActionResponse<Sale | null>> => {
  try {
    const id = idSchema.safeParse(saleId);
    if (!id.success) return invalidInput('ID de venta es requerido');
    if (reason !== undefined && (typeof reason !== 'string' || reason.length > 1000)) {
      return invalidInput('Motivo de cancelación inválido');
    }

    const existingSale = await db.sale.findFirst({
      where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
      select: {
        id: true,
        status: true,
        storeId: true,
        saleNumber: true,
        shiftId: true,
        total: true,
      },
    });
    if (!existingSale) return saleNotFound();
    if (existingSale.status === 'CANCELLED') return invalidInput('La venta ya está cancelada');

    const cancelledSale = await db.$transaction(
      async (tx) => {
        // First lock of the transaction: the sale row, as a payment on it takes it
        // before touching shifts (sale-payment-transaction.ts). Same order venta →
        // turnos, so a concurrent payment or cancellation cannot deadlock with us
        // and the payments read below are the final ones. It also makes a second
        // simultaneous cancellation fail, and the notes are read already locked so
        // an edit made after the validation is not overwritten.
        const [locked] = await tx.$queryRaw<{ notes: string | null; status: string }[]>`
          SELECT "notes", "status"::text AS "status" FROM "sales"
          WHERE "id" = ${existingSale.id}::uuid AND "status" <> 'CANCELLED'
          FOR UPDATE`;
        if (!locked) throw new SaleAlreadyCancelledError();

        // Lock, FOR SHARE and in one fixed order, every shift this cancellation
        // reads: the sale's, the ones its payments were collected in and the
        // actor's OPEN one (where the refund goes). Closing a shift takes FOR
        // UPDATE, so it waits for us and we wait for it: the rule and the refund
        // below are computed from shifts that cannot change under us.
        const actorOpenShift = await tx.cashShift.findFirst({
          where: {
            organizationId: actor.organizationId,
            openedById: actor.userId,
            status: NOT_CLOSED,
          },
          select: { id: true },
        });
        const paymentShifts = await tx.salePayment.findMany({
          where: { saleId: existingSale.id, isDeleted: false },
          select: { shiftId: true },
          distinct: ['shiftId'],
        });
        const shiftIds = [
          ...new Set([
            existingSale.shiftId,
            ...paymentShifts.map((payment) => payment.shiftId),
            ...(actorOpenShift ? [actorOpenShift.id] : []),
          ]),
        ].sort();
        const lockedShifts = await tx.$queryRaw<
          { id: string; status: string; openedById: string }[]
        >`
          SELECT "id", "status"::text AS "status", "opened_by_id"::text AS "openedById"
          FROM "cash_shifts"
          WHERE "id" = ANY(${shiftIds}::uuid[])
          ORDER BY "id"
          FOR SHARE`;
        const shiftById = new Map(lockedShifts.map((shift) => [shift.id, shift]));
        const saleShift = shiftById.get(existingSale.shiftId);
        if (!saleShift) throw new SaleNotFoundError();

        // An ADMIN corrects only its own open shift; a closed one is the owner's (ADR 0001).
        // Checked here, with the shift locked, because it may have closed since the first read.
        if (actor.role === 'ADMIN') {
          if (saleShift.status === CashShiftStatus.CLOSED) throw new AdminShiftClosedError();
          if (saleShift.openedById !== actor.userId) throw new AdminNotOwnShiftError();
          if (saleShift.status === CashShiftStatus.CLOSING) throw new ShiftInClosingError();
        }
        const saleShiftClosed = saleShift.status === CashShiftStatus.CLOSED;

        const refundShift =
          actorOpenShift && shiftById.get(actorOpenShift.id)?.status === CashShiftStatus.OPEN
            ? actorOpenShift
            : null;

        // Cash already collected in closed shifts has to be handed back from an
        // open one; cash collected in open shifts just leaves their expected,
        // which a shift in closing no longer admits.
        const payments = await tx.salePayment.findMany({
          where: { saleId: existingSale.id, isDeleted: false, paymentMethod: { type: PaymentType.CASH } },
          select: { amount: true, shiftId: true },
        });
        if (payments.some((payment) => shiftById.get(payment.shiftId)?.status === CashShiftStatus.CLOSING)) {
          throw new ShiftInClosingError();
        }
        const refund = sumAmounts(
          payments
            .filter((payment) => shiftById.get(payment.shiftId)?.status === CashShiftStatus.CLOSED)
            .map((payment) => payment.amount)
        );
        if ((saleShiftClosed || refund.gt(0)) && !refundShift) {
          const own = actorOpenShift && shiftById.get(actorOpenShift.id);
          throw own?.status === CashShiftStatus.CLOSING ? new ShiftInClosingError() : new RefundShiftNotOpenError();
        }

        // One single UPDATE: a closed shift's sale accepts only the move to
        // CANCELLED (trigger).
        const now = new Date();
        await tx.sale.update({
          where: { id: existingSale.id },
          data: {
            status: 'CANCELLED',
            cancelledAt: now,
            updatedAt: now,
            ...(reason ? { notes: `${locked.notes || ''}\nCANCELADO: ${reason}` } : {}),
          },
        });

        await audit(tx, actor, 'sale.cancelled', {
          targetType: 'sale',
          targetId: existingSale.id,
          storeId: existingSale.storeId,
          oldValues: { status: locked.status },
          newValues: {
            status: 'CANCELLED',
            saleNumber: existingSale.saleNumber,
            total: Number(existingSale.total),
            reason: reason || null,
          },
        });

        if (refund.gt(0) && refundShift) {
          await tx.cashMovement.create({
            data: {
              organizationId: actor.organizationId,
              shiftId: refundShift.id,
              type: CashMovementType.REFUND,
              amount: refund,
              reason: `Devolución de la venta ${existingSale.saleNumber}`,
              createdById: actor.userId,
              saleId: existingSale.id,
            },
          });
        }

        const items = await tx.saleItem.findMany({ where: { saleId: existingSale.id, isDeleted: false } });
        const orderedItems = items.sort((a, b) => a.productId.localeCompare(b.productId));
        for (const item of orderedItems) {
          await recordStockMovement(tx, actor.organizationId, actor.userId, {
            productId: item.productId,
            storeId: existingSale.storeId,
            type: 'IN',
            quantity: item.quantity,
            reason: `Cancelación de venta ${existingSale.saleNumber}`,
            reference: existingSale.id,
          });
        }

        return tx.sale.findUnique({ where: { id: existingSale.id }, include: saleInclude });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return { status: 200, message: 'Venta cancelada exitosamente', data: cancelledSale };
  } catch (error) {
    if (error instanceof SaleNotFoundError) return saleNotFound();
    if (error instanceof AdminShiftClosedError) {
      return {
        status: 403,
        message: 'No puedes anular una venta de un turno cerrado. Pídeselo al propietario',
        data: null,
      };
    }
    if (error instanceof AdminNotOwnShiftError) {
      return { status: 403, message: 'Solo puedes anular ventas de tu turno abierto', data: null };
    }
    if (error instanceof ShiftInClosingError) return inClosing();
    if (error instanceof RefundShiftNotOpenError) {
      return {
        status: 409,
        message: 'Necesitas un turno abierto para registrar la devolución del efectivo',
        data: null,
      };
    }
    if (error instanceof StockMovementError) return invalidInput(error.message);
    if (error instanceof SaleAlreadyCancelledError) return invalidInput('La venta ya está cancelada');
    console.error('Error cancelling sale:', error);
    return internalError();
  }
};
