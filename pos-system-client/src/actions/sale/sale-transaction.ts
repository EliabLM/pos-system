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
import { lockOwnShift } from '@pos/core/shift-close';
import { NOT_CLOSED, SHIFT_IN_CLOSING_MESSAGE } from '@pos/core/shifts';
import { businessDayKey } from '@/lib/time';
import { auditSaleDiscount } from './sale-discount';
import {
  InsufficientStockError,
  recordStockMovement,
  recordStockMovements,
  StockMovementError,
} from '../stock-movement/record-stock-movement';
import { calculateSaleTotals, lineSubtotal, sumAmounts, toMoney } from './sale-totals';
import { saleInclude } from './sale.include';
import { NO_ASSIGNED_STORE_MESSAGE } from '../common.schemas';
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

const formatSaleNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;

/** The attributed seller is not an active seller of the organization (aborts the transaction). */
class SellerNotAvailableError extends Error {}

/** No OPEN shift for this actor in the sale's store (ADR 0001 aborts the transaction). */
class ShiftNotOpenError extends Error {}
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

export const createSaleForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: CreateSaleInput
): Promise<CreateSaleResponse<Sale | null>> => {
  try {
    const parsed = createSaleInputSchema.safeParse(input);
    if (!parsed.success) {
      return invalidInput(parsed.error.issues[0]?.message ?? 'Datos de venta inválidos');
    }
    const { saleData, saleItems, salePayments } = parsed.data;
    const orgId = actor.organizationId;

    // An ADMIN only sells in its assigned store; without one it cannot sell
    if (actor.role === 'ADMIN' && !actor.storeId) {
      return { status: 403, message: NO_ASSIGNED_STORE_MESSAGE, data: null };
    }
    if (actor.role === 'ADMIN' && saleData.storeId !== actor.storeId) {
      return {
        status: 403,
        message: 'Solo puedes registrar ventas en tu tienda asignada',
        data: null,
      };
    }

    // Verificar que la tienda existe y pertenece a la organización
    const store = await db.store.findFirst({
      where: { id: saleData.storeId, organizationId: orgId, isDeleted: false },
    });
    if (!store) return invalidInput('La tienda especificada no existe');

    // Verificar cliente si se especifica
    if (saleData.customerId) {
      const customer = await db.customer.findFirst({
        where: { id: saleData.customerId, organizationId: orgId, isDeleted: false },
        select: { id: true },
      });
      if (!customer) return invalidInput('El cliente especificado no existe');
    }

    // Verificar productos (el stock se descuenta y comprueba dentro de la transacción)
    const productIds = [...new Set(saleItems.map((item) => item.productId))];
    const products = await db.product.findMany({
      where: { id: { in: productIds }, organizationId: orgId, isDeleted: false, isActive: true },
    });
    if (products.length !== productIds.length) {
      return invalidInput('Uno o más productos no existen o están inactivos');
    }

    // La unidad de medida de cada línea debe ser de la organización (A15 / #26)
    const unitMeasureIds = [
      ...new Set(saleItems.flatMap((item) => (item.unitMeasureId ? [item.unitMeasureId] : []))),
    ];
    if (unitMeasureIds.length > 0) {
      const unitMeasures = await db.unitMeasure.findMany({
        where: { id: { in: unitMeasureIds }, organizationId: orgId, isDeleted: false },
        select: { id: true },
      });
      if (unitMeasures.length !== unitMeasureIds.length) {
        return invalidInput('Una o más unidades de medida no existen');
      }
    }

    // An ADMIN does not change prices: it sells at the product's list price
    const productById = new Map(products.map((p) => [p.id, p]));
    if (actor.role === 'ADMIN') {
      // A different price from an ADMIN means the list price changed while the sale was open
      const stale = saleItems.find(
        (item) => item.unitPrice !== undefined && !productById.get(item.productId)!.salePrice.equals(toMoney(item.unitPrice))
      );
      if (stale) {
        const name = productById.get(stale.productId)!.name;
        return { status: 403, message: `El precio de ${name} cambió. Recarga la venta`, data: null };
      }
    }
    const lines = saleItems.map((item) => ({
      ...item,
      unitPrice: toMoney(item.unitPrice ?? productById.get(item.productId)!.salePrice),
    }));

    // Calcular totales (siempre en el servidor)
    const { subtotal, total } = calculateSaleTotals(lines);

    // Validar pagos. Un pago con método Crédito no es dinero cobrado: se descarta
    // y esa parte queda como saldo por cobrar con abonos.
    let collected = salePayments ?? [];
    if (collected.length > 0) {
      const paymentMethodIds = [...new Set(collected.map((p) => p.paymentMethodId))];
      const paymentMethods = await db.paymentMethod.findMany({
        where: { id: { in: paymentMethodIds }, organizationId: orgId, isDeleted: false, isActive: true },
        select: { id: true, type: true },
      });
      if (paymentMethods.length !== paymentMethodIds.length) {
        return invalidInput('Uno o más métodos de pago no son válidos');
      }
      const creditIds = new Set(
        paymentMethods.filter((m) => m.type === PaymentType.CREDIT).map((m) => m.id)
      );
      collected = collected.filter((p) => !creditIds.has(p.paymentMethodId));
    }

    // Pagada: los pagos suman el total. Pendiente: suman hasta el total, incluso ninguno.
    const paid = sumAmounts(collected.map((p) => p.amount));
    if (paid.greaterThan(total)) {
      return invalidInput('El total de pagos excede el total de la venta');
    }
    // Sin pagos informados, la venta pagada se acepta como antes (venta rápida): solo se valida lo recibido.
    if (saleData.status === 'PAID' && (salePayments?.length ?? 0) > 0 && !paid.equals(total)) {
      return invalidInput('El total de pagos no coincide con el total de la venta');
    }

    const newSale = await db.$transaction(
      async (tx) => {
        // El vendedor atribuido debe ser de la organización y estar activo. Se
        // comprueba dentro de la transacción, antes del consecutivo: si no es
        // válido, la venta no queda guardada ni consume número ni stock.
        const seller = await tx.seller.findFirst({
          where: {
            id: saleData.sellerId,
            organizationId: orgId,
            isActive: true,
            isDeleted: false,
          },
          select: { id: true },
        });
        if (!seller) throw new SellerNotAvailableError();

        // ADR 0001: every sale belongs to an OPEN shift of the actor in the
        // sale's store. Checked in the same transaction: without one, no sale,
        // no number and no stock change.
        // Locked: a count waits for this sale, or this sale sees the count.
        const shift = await lockOwnShift(tx, actor, { storeId: saleData.storeId });
        if (!shift) throw new ShiftNotOpenError();
        if (shift.status === CashShiftStatus.CLOSING) throw new ShiftInClosingError();

        // Consecutivo con incremento atómico (UPDATE ... RETURNING). Bloquea la
        // fila de la tienda hasta el commit: las ventas de una tienda se
        // numeran en orden y un rollback no consume número.
        const counter = await tx.store.update({
          where: { id: saleData.storeId, organizationId: orgId, isDeleted: false },
          data: { lastSaleNumber: { increment: 1 } },
          select: { saleNumberPrefix: true, lastSaleNumber: true },
        });
        const saleNumber = formatSaleNumber(counter.saleNumberPrefix, counter.lastSaleNumber);

        // A sale dated on a past business day was collected that day (#198): what
        // is paid with it takes the sale date, not the time it is typed in.
        const now = new Date();
        const saleDate = saleData.saleDate ?? now;
        const backdated = businessDayKey(saleDate) < businessDayKey(now);

        // Lista blanca de campos; identidad y tenant del actor
        const sale = await tx.sale.create({
          data: {
            organizationId: orgId,
            storeId: saleData.storeId,
            userId: actor.userId,
            sellerId: saleData.sellerId,
            shiftId: shift.id,
            customerId: saleData.customerId ?? null,
            status: saleData.status,
            saleDate,
            dueDate: saleData.status === 'PENDING' ? saleData.dueDate ?? null : null,
            paidDate: saleData.status === 'PAID' ? new Date() : null,
            notes: saleData.notes ?? null,
            saleNumber,
            subtotal,
            total,
          },
        });

        // Ítems, stock y pagos en un número fijo de consultas, sin importar
        // cuántas líneas tenga la venta (#28). El stock bloquea los productos
        // en orden de id: dos ventas con los mismos productos no se interbloquean.
        const orderedItems = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
        await tx.saleItem.createMany({
          data: orderedItems.map((itemData) => ({
            saleId: sale.id,
            productId: itemData.productId,
            unitMeasureId: itemData.unitMeasureId ?? null,
            quantity: itemData.quantity,
            unitPrice: itemData.unitPrice,
            subtotal: lineSubtotal(itemData),
          })),
        });

        await auditSaleDiscount(
          tx,
          actor,
          sale,
          orderedItems.map((line) => ({ ...line, listPrice: productById.get(line.productId)!.salePrice }))
        );

        await recordStockMovements(
          tx,
          orgId,
          actor.userId,
          orderedItems.map((itemData) => ({
            productId: itemData.productId,
            storeId: saleData.storeId,
            type: 'OUT',
            quantity: itemData.quantity,
            reason: `Venta ${sale.saleNumber}`,
            reference: sale.id,
          }))
        );

        if (collected.length > 0) {
          await tx.salePayment.createMany({
            data: collected.map((paymentData) => ({
              saleId: sale.id,
              shiftId: shift.id,
              paymentMethodId: paymentData.paymentMethodId,
              amount: toMoney(paymentData.amount),
              reference: paymentData.reference ?? null,
              notes: paymentData.notes ?? null,
              paymentDate: backdated ? saleDate : paymentData.paymentDate ?? now,
            })),
          });
        }

        return tx.sale.findUnique({ where: { id: sale.id }, include: saleInclude });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return { status: 201, message: 'Venta creada exitosamente', data: newSale };
  } catch (error) {
    if (error instanceof SellerNotAvailableError) {
      return invalidInput('El vendedor no existe o está inactivo');
    }
    if (error instanceof ShiftInClosingError) return inClosing();
    if (error instanceof ShiftNotOpenError) {
      return {
        status: 409,
        message: 'No tienes un turno abierto en esta tienda. Abre un turno para vender',
        data: null,
      };
    }
    if (error instanceof InsufficientStockError) {
      return { ...invalidInput(error.message), stockShortages: error.shortages };
    }
    if (error instanceof StockMovementError) return invalidInput(error.message);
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
