import { Prisma, PrismaClient, SalePayment } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { RuleError } from '@pos/core/errors';
import { assertPaymentStore } from '@pos/core/sale-access';
import { addSalePayment, deleteSalePayment, updateSalePayment } from '@pos/core/sale-payments';
import { ruleErrorResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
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
 * shared Prisma client, so they run against real PostgreSQL in tests. The rules
 * are the core's (`@pos/core/sale-payments`), shared with the API.
 */
export { lockSale, manualStatusDenial } from '@pos/core/sale-payments';

const invalidInput = (message: string) => ({ status: 400, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

export const salePaymentInclude = {
  sale: { select: { id: true, saleNumber: true, total: true, status: true, saleDate: true } },
  paymentMethod: true,
} satisfies Prisma.SalePaymentInclude;

export type SalePaymentWithRelations = Prisma.SalePaymentGetPayload<{
  include: typeof salePaymentInclude;
}>;

/** What a rule of the core said, or a 500 for anything else. */
const failure = (error: unknown, action: string) => {
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${action} sale payment:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    return invalidInput('Una de las referencias especificadas no existe');
  }
  return internalError();
};

export const addSalePaymentForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleIdInput: string,
  paymentInput: SalePaymentInput
): Promise<ActionResponse<SalePaymentWithRelations | null>> => {
  const id = idSchema.safeParse(saleIdInput);
  if (!id.success) return invalidInput('ID de venta es requerido');
  const parsed = salePaymentInputSchema.safeParse(paymentInput);
  if (!parsed.success) return invalidInput('El monto del pago debe ser mayor a 0');
  try {
    const created = await db.$transaction(async (tx) => {
      const payment = await addSalePayment(tx, actor, id.data, parsed.data);
      return tx.salePayment.findUniqueOrThrow({ where: { id: payment.id }, include: salePaymentInclude });
    }, TRANSACTION_OPTIONS);
    return { status: 201, message: 'Pago agregado exitosamente', data: created };
  } catch (error) {
    return failure(error, 'adding');
  }
};

export const updateSalePaymentForActor = async (
  db: PrismaClient,
  actor: Actor,
  paymentIdInput: string,
  updateInput: UpdateSalePaymentInput
): Promise<ActionResponse<SalePayment | null>> => {
  const id = idSchema.safeParse(paymentIdInput);
  if (!id.success) return invalidInput('ID del pago es requerido');
  const parsed = updateSalePaymentInputSchema.safeParse(updateInput);
  if (!parsed.success) return invalidInput('Datos del pago inválidos');
  try {
    const updated = await db.$transaction(async (tx) => {
      await updateSalePayment(tx, actor, { paymentId: id.data }, parsed.data);
      return tx.salePayment.findUniqueOrThrow({ where: { id: id.data }, include: salePaymentInclude });
    }, TRANSACTION_OPTIONS);
    return { status: 200, message: 'Pago actualizado exitosamente', data: updated };
  } catch (error) {
    return failure(error, 'updating');
  }
};

export const deleteSalePaymentForActor = async (
  db: PrismaClient,
  actor: Actor,
  paymentIdInput: string
): Promise<ActionResponse<null>> => {
  const id = idSchema.safeParse(paymentIdInput);
  if (!id.success) return invalidInput('ID del pago es requerido');
  try {
    await db.$transaction(
      (tx) => deleteSalePayment(tx, actor, { paymentId: id.data }),
      TRANSACTION_OPTIONS
    );
    return { status: 200, message: 'Pago eliminado exitosamente', data: null };
  } catch (error) {
    return failure(error, 'deleting');
  }
};

export const listSalePaymentsForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleIdInput: string
): Promise<ActionResponse<SalePaymentWithRelations[] | null>> => {
  const id = idSchema.safeParse(saleIdInput);
  if (!id.success) return invalidInput('ID de venta es requerido');
  try {
    const sale = await db.sale.findFirst({
      where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
      select: { storeId: true },
    });
    if (!sale) return { status: 200, message: 'Pagos de venta obtenidos exitosamente', data: [] };
    assertPaymentStore(actor, sale.storeId);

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
    return failure(error, 'fetching');
  }
};
