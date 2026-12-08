import {
  CashShiftStatus,
  PaymentType,
  Prisma,
  PrismaClient,
  SalePayment,
  SaleStatus,
} from '@/generated/prisma/client';
import { ActionResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { NO_ASSIGNED_STORE_MESSAGE } from '../common.schemas';
import { sumAmounts, toMoney } from '../sale/sale-totals';
import {
  idSchema,
  salePaymentInputSchema,
  updateSalePaymentInputSchema,
  type SalePaymentInput,
  type UpdateSalePaymentInput,
} from '../sale/sale.schemas';

/**
 * Abonos (pagos de una venta) for an already authorized actor. NOT server
 * actions: `addSalePayment` & co. resolve the actor and call here with the
 * shared Prisma client, so the rules run against real PostgreSQL in tests.
 *
 * A payment counts in the shift where the money enters (GLOSSARY.md, "Efectivo
 * esperado"), which may differ from the shift of its sale: the shift of the
 * actor recording it. A payment of a closed shift is never changed (ADR 0001).
 */

const invalidInput = (message: string) => ({ status: 400, message, data: null }) as const;
const forbidden = (message: string) => ({ status: 403, message, data: null }) as const;
const notFound = (message: string) => ({ status: 404, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

const CLOSED_SHIFT_MESSAGE =
  'El pago pertenece a un turno cerrado y no se puede modificar. Registra la corrección en tu turno abierto';
const OTHER_SHIFT_MESSAGE = 'Solo puedes modificar los pagos de tu propio turno abierto';
const NO_OPEN_SHIFT_MESSAGE = 'No tienes un turno abierto. Abre un turno para registrar abonos';

export const salePaymentInclude = {
  sale: { select: { id: true, saleNumber: true, total: true, status: true, saleDate: true } },
  paymentMethod: true,
} satisfies Prisma.SalePaymentInclude;

export type SalePaymentWithRelations = Prisma.SalePaymentGetPayload<{
  include: typeof salePaymentInclude;
}>;

class AbonoError extends Error {
  constructor(readonly response: { status: number; message: string }) {
    super(response.message);
  }
}
const abort = (response: { status: number; message: string }): never => {
  throw new AbonoError(response);
};

/**
 * An ADMIN only works with the sales of its assigned store (an OWNER with any
 * of the organization). Returns the denial or null.
 */
const storeDenial = (actor: Actor, saleStoreId: string) => {
  if (actor.role !== 'ADMIN') return null;
  if (!actor.storeId) return forbidden(NO_ASSIGNED_STORE_MESSAGE);
  if (saleStoreId !== actor.storeId) {
    return forbidden('Solo puedes gestionar los pagos de las ventas de tu tienda asignada');
  }
  return null;
};

export const lockSale = async (tx: Prisma.TransactionClient, organizationId: string, saleId: string) => {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "sales"
    WHERE "id" = ${saleId}::uuid AND "organization_id" = ${organizationId}::uuid
    FOR UPDATE`;
  return locked.length > 0;
};

/**
 * The actor's OPEN shift, locked FOR SHARE: closing it (FOR UPDATE) waits for
 * this payment, so the expected cash is never computed from a stale state.
 */
const lockOpenShift = async (tx: Prisma.TransactionClient, actor: Actor) => {
  const shift = await tx.cashShift.findFirst({
    where: {
      organizationId: actor.organizationId,
      openedById: actor.userId,
      status: CashShiftStatus.OPEN,
    },
    select: { id: true },
  });
  if (!shift) return null;
  const locked = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "cash_shifts"
    WHERE "id" = ${shift.id}::uuid FOR SHARE`;
  return locked[0]?.status === CashShiftStatus.OPEN ? shift.id : null;
};

/** A payment with the Crédito method (older sales) is not money collected: it never counts as paid. */
const collected = { paymentMethod: { type: { not: PaymentType.CREDIT } } } satisfies Prisma.SalePaymentWhereInput;

const paidAmount = async (tx: Prisma.TransactionClient, saleId: string) => {
  const payments = await tx.salePayment.findMany({
    where: { saleId, isDeleted: false, ...collected },
    select: { amount: true },
  });
  return sumAmounts(payments.map((payment) => payment.amount));
};

/** Settlement state of the sale from what has been paid (abonos only touch status and paidDate). */
const syncSaleStatus = async (
  tx: Prisma.TransactionClient,
  sale: { id: string; total: Prisma.Decimal; status: string },
  paid: Prisma.Decimal
) => {
  if (sale.status === 'CANCELLED') return;
  const isFullyPaid = paid.greaterThanOrEqualTo(sale.total);
  if (isFullyPaid && sale.status !== 'PAID') {
    await tx.sale.update({
      where: { id: sale.id },
      data: { status: 'PAID', paidDate: new Date() },
    });
  } else if (!isFullyPaid && sale.status === 'PAID') {
    await tx.sale.update({
      where: { id: sale.id },
      data: { status: 'PENDING', paidDate: null },
    });
  }
};

/**
 * A status set by hand (`updateSale`) must agree with what has been collected,
 * as the one derived from the abonos does. Call it with the sale row locked.
 * Returns why the change is rejected, or null.
 */
export const manualStatusDenial = async (
  tx: Prisma.TransactionClient,
  sale: { id: string; total: Prisma.Decimal; status: SaleStatus },
  next: SaleStatus
): Promise<string | null> => {
  // Its stock and money were already returned: bringing it back would not take them again.
  if (sale.status === 'CANCELLED') return 'Una venta anulada no puede cambiar de estado';
  const paid = await paidAmount(tx, sale.id);
  const isFullyPaid = paid.greaterThanOrEqualTo(sale.total);
  if (next === 'PAID' && !isFullyPaid) {
    return 'La venta tiene saldo pendiente. Registra el abono y quedará pagada';
  }
  if (next !== 'PAID' && isFullyPaid) {
    return 'La venta ya está cobrada. Corrige o elimina el pago para dejarla pendiente';
  }
  return null;
};

export const addSalePaymentForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleIdInput: string,
  paymentInput: SalePaymentInput
): Promise<ActionResponse<SalePaymentWithRelations | null>> => {
  try {
    const id = idSchema.safeParse(saleIdInput);
    if (!id.success) return invalidInput('ID de venta es requerido');
    const parsed = salePaymentInputSchema.safeParse(paymentInput);
    if (!parsed.success) return invalidInput('El monto del pago debe ser mayor a 0');
    const payment = parsed.data;

    const found = await db.sale.findFirst({
      where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
      select: { id: true, storeId: true },
    });
    if (!found) return notFound('Venta no encontrada');
    const denied = storeDenial(actor, found.storeId);
    if (denied) return denied;

    const method = await db.paymentMethod.findFirst({
      where: {
        id: payment.paymentMethodId,
        organizationId: actor.organizationId,
        isDeleted: false,
        isActive: true,
      },
      select: { id: true, type: true },
    });
    if (!method || method.type === PaymentType.CREDIT) {
      return invalidInput('Método de pago no válido');
    }

    const created = await db.$transaction(
      async (tx) => {
        // The sale row is locked: two simultaneous abonos cannot overpay it.
        if (!(await lockSale(tx, actor.organizationId, found.id))) {
          return abort({ status: 404, message: 'Venta no encontrada' });
        }
        const sale = await tx.sale.findUniqueOrThrow({
          where: { id: found.id },
          select: { id: true, status: true, total: true },
        });
        if (sale.status === 'CANCELLED') {
          return abort({ status: 400, message: 'No se pueden agregar pagos a una venta cancelada' });
        }

        // The money enters in the shift of whoever records it. Cash requires
        // one; the DB requires it for every method (shift_id is NOT NULL).
        const shiftId = await lockOpenShift(tx, actor);
        if (!shiftId) {
          return abort({
            status: 409,
            message:
              method.type === PaymentType.CASH
                ? 'Un abono en efectivo exige un turno abierto. Abre un turno para registrarlo'
                : NO_OPEN_SHIFT_MESSAGE,
          });
        }

        const paid = await paidAmount(tx, sale.id);
        const remaining = sale.total.minus(paid);
        const amount = toMoney(payment.amount);
        if (amount.greaterThan(remaining)) {
          return abort({
            status: 400,
            message: `El monto excede el saldo pendiente de ${remaining.toString()}`,
          });
        }

        const newPayment = await tx.salePayment.create({
          data: {
            saleId: sale.id,
            shiftId,
            paymentMethodId: method.id,
            amount,
            reference: payment.reference ?? null,
            notes: payment.notes ?? null,
            paymentDate: payment.paymentDate ?? new Date(),
          },
          include: salePaymentInclude,
        });
        await syncSaleStatus(tx, sale, paid.plus(amount));
        return newPayment;
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return { status: 201, message: 'Pago agregado exitosamente', data: created };
  } catch (error) {
    if (error instanceof AbonoError) {
      return { status: error.response.status, message: error.response.message, data: null };
    }
    console.error('Error adding sale payment:', error);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return invalidInput('Una de las referencias especificadas no existe');
    }
    return internalError();
  }
};

/** The payment with its sale, only when it belongs to the actor's organization. */
const loadPayment = (db: PrismaClient | Prisma.TransactionClient, actor: Actor, paymentId: string) =>
  db.salePayment.findFirst({
    where: {
      id: paymentId,
      isDeleted: false,
      sale: { organizationId: actor.organizationId, isDeleted: false },
    },
    include: {
      shift: { select: { status: true, openedById: true } },
      sale: { select: { id: true, storeId: true, status: true, total: true } },
    },
  });

/**
 * Locks the sale and re-reads the payment inside the transaction, so the
 * "closed shift" check is made against the same state the write sees.
 */
const lockedPayment = async (tx: Prisma.TransactionClient, actor: Actor, paymentId: string) => {
  const existing = await loadPayment(tx, actor, paymentId);
  if (!existing) return abort({ status: 404, message: 'Pago no encontrado' });
  await lockSale(tx, actor.organizationId, existing.sale.id);
  const payment = await loadPayment(tx, actor, paymentId);
  if (!payment) return abort({ status: 404, message: 'Pago no encontrado' });
  if (payment.shift.status !== CashShiftStatus.OPEN) {
    return abort({ status: 409, message: CLOSED_SHIFT_MESSAGE });
  }
  // An ADMIN only changes the payments of its own open shift: editing another
  // person's would change that person's arqueo. An OWNER may with any open one.
  if (actor.role === 'ADMIN' && payment.shift.openedById !== actor.userId) {
    return abort({ status: 403, message: OTHER_SHIFT_MESSAGE });
  }
  if (payment.sale.status === 'CANCELLED') {
    return abort({ status: 400, message: 'No se pueden modificar pagos de una venta cancelada' });
  }
  return payment;
};

export const updateSalePaymentForActor = async (
  db: PrismaClient,
  actor: Actor,
  paymentIdInput: string,
  updateInput: UpdateSalePaymentInput
): Promise<ActionResponse<SalePayment | null>> => {
  try {
    const id = idSchema.safeParse(paymentIdInput);
    if (!id.success) return invalidInput('ID del pago es requerido');
    const parsed = updateSalePaymentInputSchema.safeParse(updateInput);
    if (!parsed.success) return invalidInput('Datos del pago inválidos');
    const update = parsed.data;

    const found = await loadPayment(db, actor, id.data);
    if (!found) return notFound('Pago no encontrado');
    const denied = storeDenial(actor, found.sale.storeId);
    if (denied) return denied;

    const updated = await db.$transaction(
      async (tx) => {
        const payment = await lockedPayment(tx, actor, id.data);

        if (update.amount !== undefined) {
          const others = await tx.salePayment.findMany({
            where: { saleId: payment.sale.id, isDeleted: false, id: { not: payment.id }, ...collected },
            select: { amount: true },
          });
          const newTotal = sumAmounts(others.map((other) => other.amount)).plus(
            toMoney(update.amount)
          );
          if (newTotal.greaterThan(payment.sale.total)) {
            return abort({ status: 400, message: 'El nuevo monto excede el total de la venta' });
          }
        }

        const result = await tx.salePayment.update({
          where: { id: payment.id },
          data: {
            amount: update.amount === undefined ? undefined : toMoney(update.amount),
            reference: update.reference,
            notes: update.notes,
            paymentDate: update.paymentDate,
          },
          include: salePaymentInclude,
        });
        await syncSaleStatus(tx, payment.sale, await paidAmount(tx, payment.sale.id));
        return result;
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return { status: 200, message: 'Pago actualizado exitosamente', data: updated };
  } catch (error) {
    if (error instanceof AbonoError) {
      return { status: error.response.status, message: error.response.message, data: null };
    }
    console.error('Error updating sale payment:', error);
    return internalError();
  }
};

export const deleteSalePaymentForActor = async (
  db: PrismaClient,
  actor: Actor,
  paymentIdInput: string
): Promise<ActionResponse<null>> => {
  try {
    const id = idSchema.safeParse(paymentIdInput);
    if (!id.success) return invalidInput('ID del pago es requerido');

    const found = await loadPayment(db, actor, id.data);
    if (!found) return notFound('Pago no encontrado');
    const denied = storeDenial(actor, found.sale.storeId);
    if (denied) return denied;

    await db.$transaction(
      async (tx) => {
        const payment = await lockedPayment(tx, actor, id.data);
        await tx.salePayment.update({
          where: { id: payment.id },
          data: { isDeleted: true, deletedAt: new Date() },
        });
        await syncSaleStatus(tx, payment.sale, await paidAmount(tx, payment.sale.id));
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return { status: 200, message: 'Pago eliminado exitosamente', data: null };
  } catch (error) {
    if (error instanceof AbonoError) {
      return { status: error.response.status, message: error.response.message, data: null };
    }
    console.error('Error deleting sale payment:', error);
    return internalError();
  }
};

export const listSalePaymentsForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleIdInput: string
): Promise<ActionResponse<SalePaymentWithRelations[] | null>> => {
  try {
    const id = idSchema.safeParse(saleIdInput);
    if (!id.success) return invalidInput('ID de venta es requerido');

    const sale = await db.sale.findFirst({
      where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
      select: { storeId: true },
    });
    if (!sale) return { status: 200, message: 'Pagos de venta obtenidos exitosamente', data: [] };
    const denied = storeDenial(actor, sale.storeId);
    if (denied) return denied;

    const payments = await db.salePayment.findMany({
      where: {
        saleId: id.data,
        isDeleted: false,
        sale: { organizationId: actor.organizationId, isDeleted: false },
      },
      include: salePaymentInclude,
      orderBy: { paymentDate: 'desc' },
    });
    return { status: 200, message: 'Pagos de venta obtenidos exitosamente', data: payments };
  } catch (error) {
    console.error('Error fetching sale payments:', error);
    return internalError();
  }
};
