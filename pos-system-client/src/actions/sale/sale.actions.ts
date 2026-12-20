'use server';

import { auditChange } from '@pos/core/audit';
import { RuleError } from '@pos/core/errors';
import { InvalidCursorError } from '@pos/core/pagination';
import { Sale, Prisma, MembershipRole } from '@pos/core/prisma/client';
import { findSaleRecord, findSales } from '@pos/core/sale-queries';
import { holdNewSaleCustomer } from '@pos/core/sales';
import { isShiftInClosingError, SHIFT_IN_CLOSING_MESSAGE } from '@pos/core/shifts';
import { ActionResponse, CreateSaleResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import { ruleErrorResponse } from '../transaction-errors';
import { dueDateRemovalDenial, lockSale, manualStatusDenial } from '../sale-payment/sale-payment-transaction';
import { cancelSaleForActor, createSaleForActor } from './sale-transaction';
import { saleInclude, saleItemOmit, saleProductSelect, saleSellerSelect, saleUserSelect } from './sale.include';
import {
  idSchema,
  saleCursorSchema,
  saleFiltersSchema,
  updateSaleInputSchema,
  type CreateSaleInput,
  type SaleCursorInput,
  type SaleFiltersInput,
  type UpdateSaleInput,
} from './sale.schemas';
import { DEFAULT_PAGE_SIZE } from '../common.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;
const saleNotFound = () =>
  ({ status: 404, message: 'Venta no encontrada', data: null }) as const;
const readDenial = (error: unknown) =>
  actorErrorResponse(error) ?? (error instanceof RuleError ? ruleErrorResponse(error) : null);

export const createSale = async (
  input: CreateSaleInput
): Promise<CreateSaleResponse<Serialized<Sale> | null>> => {
  try {
    const actor = await requireActor();
    const result = await createSaleForActor(prisma, actor, input);
    return { ...result, data: result.data && serializeDecimals(result.data) };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const getSales = async (
  filtersInput?: SaleFiltersInput,
  includeDeleted: boolean = false,
  pageInput?: SaleCursorInput
): Promise<
  ActionResponse<{ sales: Serialized<Sale & { overdue: boolean }>[]; nextCursor: string | null } | null>
> => {
  try {
    const actor = await requireActor();
    const parsedFilters = saleFiltersSchema.safeParse(filtersInput);
    const parsedPage = saleCursorSchema.safeParse(pageInput);
    if (!parsedFilters.success || !parsedPage.success) {
      return invalidInput('Filtros de ventas inválidos');
    }

    const { data: sales, nextCursor } = await findSales(prisma, actor, parsedFilters.data ?? {}, {
      include: saleInclude,
      includeDeleted: includeDeleted === true,
      cursor: parsedPage.data?.cursor,
      limit: parsedPage.data?.limit ?? DEFAULT_PAGE_SIZE,
    });

    return {
      status: 200,
      message: 'Ventas obtenidas exitosamente',
      data: { sales: serializeDecimals(sales), nextCursor },
    };
  } catch (error) {
    const denied = readDenial(error);
    if (denied) return denied;
    if (error instanceof InvalidCursorError) return invalidInput(error.message);
    console.error('Error fetching sales:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const saleIncludeForType = {
  store: true,
  customer: true,
  user: { select: saleUserSelect },
  seller: { select: saleSellerSelect },
  pendingSale: { select: { id: true } },
  saleItems: {
    omit: saleItemOmit,
    include: {
      product: { select: saleProductSelect },
      unitMeasure: true,
    },
  },
  salePayments: {
    include: {
      paymentMethod: true,
      shift: { select: { status: true, openedById: true } },
    },
  },
  _count: {
    select: {
      saleItems: true,
      salePayments: true,
    },
  },
} as const satisfies Prisma.SaleInclude;

export type SaleWithRelations = Prisma.SaleGetPayload<{
  include: typeof saleIncludeForType;
}> & { overdue: boolean };

export const getSaleById = async (
  saleId: string
): Promise<ActionResponse<Serialized<SaleWithRelations> | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(saleId);
    if (!id.success) return invalidInput('ID de venta es requerido');

    const sale = await findSaleRecord(prisma, actor, { id: id.data }, saleInclude);

    if (!sale) return saleNotFound();

    return {
      status: 200,
      message: 'Venta obtenida exitosamente',
      data: serializeDecimals(sale) as unknown as Serialized<SaleWithRelations>,
    };
  } catch (error) {
    const denied = readDenial(error);
    if (denied) return denied;
    console.error('Error fetching sale:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

export const updateSale = async (
  saleId: string,
  updateInput: UpdateSaleInput
): Promise<ActionResponse<Serialized<Sale> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(saleId);
    if (!id.success) return invalidInput('ID de venta es requerido');
    const parsed = updateSaleInputSchema.safeParse(updateInput);
    if (!parsed.success) return invalidInput('Datos de venta inválidos');
    const updateData = parsed.data;
    if (updateData.status === 'CANCELLED') {
      return invalidInput(
        'Para anular una venta usa la opción de anular: así se devuelven el stock y el dinero'
      );
    }

    const existingSale = await prisma.sale.findFirst({
      where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
      select: { id: true },
    });

    if (!existingSale) return saleNotFound();

    const result = await prisma.$transaction(async (tx) => {
      await lockSale(tx, actor.organizationId, existingSale.id);
      const current = await tx.sale.findUniqueOrThrow({
        where: { id: existingSale.id },
        select: {
          id: true,
          storeId: true,
          status: true,
          total: true,
          dueDate: true,
          paidDate: true,
          notes: true,
          shiftId: true,
          customerId: true,
        },
      });
      await holdNewSaleCustomer(tx, actor.organizationId, current, updateData.customerId);
      const next = updateData.status ?? current.status;
      const statusChanges = next !== current.status;
      if (statusChanges) {
        const message = await manualStatusDenial(tx, current, next);
        if (message) return { denial: message };
      }
      if (updateData.dueDate === null) {
        const message = await dueDateRemovalDenial(tx, current);
        if (message) return { denial: message };
      }

      let paidDate: Date | null | undefined;
      if (next === 'PAID') {
        paidDate = statusChanges ? updateData.paidDate ?? new Date() : updateData.paidDate;
      } else if (statusChanges) {
        paidDate = null;
      }

      const sale = await tx.sale.update({
        where: { id: existingSale.id },
        data: {
          customerId: updateData.customerId,
          status: updateData.status,
          dueDate: updateData.dueDate,
          paidDate,
          notes: updateData.notes,
          updatedAt: new Date(),
        },
        include: saleInclude,
      });
      await auditChange(
        tx,
        actor,
        'sale.updated',
        { targetType: 'sale', targetId: sale.id, storeId: current.storeId },
        current,
        {
          customerId: sale.customerId,
          status: sale.status,
          dueDate: sale.dueDate,
          paidDate: sale.paidDate,
          notes: sale.notes,
        },
      );
      return { sale };
    }, { maxWait: 10000, timeout: 30000 });
    if ('denial' in result) return invalidInput(result.denial);

    return {
      status: 200,
      message: 'Venta actualizada exitosamente',
      data: serializeDecimals(result.sale),
    };
  } catch (error) {
    const denied = readDenial(error);
    if (denied) return denied;
    if (isShiftInClosingError(error)) {
      return { status: 409, message: SHIFT_IN_CLOSING_MESSAGE, data: null };
    }
    console.error('Error updating sale:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return saleNotFound();
      if (error.code === 'P2003') {
        return {
          status: 400,
          message: 'Una de las referencias especificadas no existe',
          data: null,
        };
      }
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

export const cancelSale = async (
  saleId: string,
  reason?: string
): Promise<ActionResponse<Serialized<Sale> | null>> => {
  try {
    const actor = await requireActor();
    const result = await cancelSaleForActor(prisma, actor, saleId, reason);
    return { ...result, data: result.data && serializeDecimals(result.data) };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};
