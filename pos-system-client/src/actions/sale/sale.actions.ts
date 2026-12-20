'use server';

import { RuleError } from '@pos/core/errors';
import { InvalidCursorError } from '@pos/core/pagination';
import { Sale, Prisma } from '@pos/core/prisma/client';
import { findSaleRecord, findSales } from '@pos/core/sale-queries';
import { ActionResponse, CreateSaleResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import { ruleErrorResponse } from '../transaction-errors';
import { cancelSaleForActor, createSaleForActor } from './sale-transaction';
import { saleInclude, saleItemOmit, saleProductSelect, saleSellerSelect, saleUserSelect } from './sale.include';
import {
  idSchema,
  saleCursorSchema,
  saleFiltersSchema,
  type CreateSaleInput,
  type SaleCursorInput,
  type SaleFiltersInput,
} from './sale.schemas';
import { DEFAULT_PAGE_SIZE } from '../common.schemas';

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
