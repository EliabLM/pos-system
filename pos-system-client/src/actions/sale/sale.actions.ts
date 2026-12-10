'use server';

import { RuleError } from '@pos/core/errors';
import { InvalidCursorError } from '@pos/core/pagination';
import { Sale, Prisma, SaleStatus, MembershipRole } from '@pos/core/prisma/client';
import { AS_CREDIT, findSaleRecord, findSales, overdueWhere } from '@pos/core/sale-queries';
import { isShiftInClosingError, SHIFT_IN_CLOSING_MESSAGE } from '@pos/core/shifts';
import { ActionResponse, CreateSaleResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import { ruleErrorResponse } from '../transaction-errors';
import { lockSale, manualStatusDenial } from '../sale-payment/sale-payment-transaction';
import { cancelSaleForActor, createSaleForActor } from './sale-transaction';
import { saleInclude, saleProductSelect, saleSellerSelect, saleUserSelect } from './sale.include';
import {
  analyticsInputSchema,
  idSchema,
  saleCursorSchema,
  saleFiltersSchema,
  updateSaleInputSchema,
  type CreateSaleInput,
  type PaginationInput,
  type SaleCursorInput,
  type SaleFiltersInput,
  type UpdateSaleInput,
} from './sale.schemas';
import { DEFAULT_PAGE_SIZE, pageArgs, scopedStoreId } from '../common.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;
const saleNotFound = () =>
  ({ status: 404, message: 'Venta no encontrada', data: null }) as const;
/** Lo que una lectura niega: sin sesión o membresía, o una regla del núcleo. */
const readDenial = (error: unknown) =>
  actorErrorResponse(error) ?? (error instanceof RuleError ? ruleErrorResponse(error) : null);

// ===========================
// SALE ACTIONS
// ===========================

// CREATE SALE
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

// GET SALES (organización del actor)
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

    // Qué ventas ve cada rol lo decide el núcleo (RBAC: el ADMIN solo su tienda).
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

// Definir el tipo de include sin where clauses para una correcta inferencia de tipos
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const saleIncludeForType = {
  store: true,
  customer: true,
  user: { select: saleUserSelect },
  seller: { select: saleSellerSelect },
  pendingSale: { select: { id: true } },
  saleItems: {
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

// Tipo para venta con todas las relaciones incluidas
export type SaleWithRelations = Prisma.SaleGetPayload<{
  include: typeof saleIncludeForType;
}> & { overdue: boolean };

// GET SALE BY ID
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

// GET SALE BY NUMBER
export const getSaleBySaleNumber = async (
  storeId: string,
  saleNumber: string
): Promise<ActionResponse<Serialized<SaleWithRelations> | null>> => {
  try {
    const actor = await requireActor();
    const store = idSchema.safeParse(storeId);
    if (!store.success || typeof saleNumber !== 'string' || !saleNumber.trim() || saleNumber.length > 64) {
      return invalidInput('Número de venta es requerido');
    }

    // El administrador solo encuentra ventas de su tienda: pedir otra da 404 sin consultar.
    const sale = await findSaleRecord(
      prisma,
      actor,
      { storeId: store.data, saleNumber: saleNumber.trim() },
      saleInclude
    );

    if (!sale) return saleNotFound();

    return {
      status: 200,
      message: 'Venta obtenida exitosamente',
      data: serializeDecimals(sale) as unknown as Serialized<SaleWithRelations>,
    };
  } catch (error) {
    const denied = readDenial(error);
    if (denied) return denied;
    console.error('Error fetching sale by number:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// UPDATE SALE (solo OWNER). No anula: eso es `cancelSale`, que devuelve stock y dinero.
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

    // Verificar cliente si se está actualizando
    if (updateData.customerId) {
      const customer = await prisma.customer.findFirst({
        where: {
          id: updateData.customerId,
          organizationId: actor.organizationId,
          isDeleted: false,
        },
        select: { id: true },
      });

      if (!customer) {
        return {
          status: 400,
          message: 'El cliente especificado no existe',
          data: null,
        };
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      // Same lock as abonos and cancellation: the status and payments checked are the final ones.
      await lockSale(tx, actor.organizationId, existingSale.id);
      const current = await tx.sale.findUniqueOrThrow({
        where: { id: existingSale.id },
        select: { id: true, status: true, total: true },
      });
      const next = updateData.status ?? current.status;
      const statusChanges = next !== current.status;
      if (statusChanges) {
        const message = await manualStatusDenial(tx, current, next);
        if (message) return { denial: message };
      }

      // Only a paid sale has a payment date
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
      return { sale };
    }, { maxWait: 10000, timeout: 30000 });
    if ('denial' in result) return invalidInput(result.denial);

    return {
      status: 200,
      message: 'Venta actualizada exitosamente',
      data: serializeDecimals(result.sale),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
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

// CANCEL SALE (OWNER; ADMIN solo en su turno abierto, lo valida la transacción)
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

// ===========================
// ANALYTICS AND REPORTS
// ===========================

// GET SALES ANALYTICS
export const getSalesAnalytics = async (
  dateFrom?: Date | string,
  dateTo?: Date | string,
  storeId?: string
): Promise<
  ActionResponse<{
    totalSales: number;
    totalRevenue: number;
    averageSaleAmount: number;
    salesByStatus: { status: SaleStatus; count: number; total: number }[];
    salesByStore: {
      storeId: string;
      storeName: string;
      count: number;
      total: number;
    }[];
    topProducts: {
      productId: string;
      productName: string;
      quantity: number;
      revenue: number;
    }[];
    dailySales: { date: string; count: number; total: number }[];
  } | null>
> => {
  try {
    const actor = await requireActor();
    const parsed = analyticsInputSchema.safeParse({ dateFrom, dateTo, storeId });
    if (!parsed.success) return invalidInput('Filtros de analíticas inválidos');
    const input = parsed.data;
    const orgId = actor.organizationId;

    const whereClause: Prisma.SaleWhereInput = {
      organizationId: orgId,
      isDeleted: false,
    };

    if (input.dateFrom || input.dateTo) {
      whereClause.saleDate = {};
      if (input.dateFrom) whereClause.saleDate.gte = input.dateFrom;
      if (input.dateTo) whereClause.saleDate.lte = input.dateTo;
    }

    const scopedStore = scopedStoreId(actor, input.storeId);
    if (scopedStore) whereClause.storeId = scopedStore;

    // Agregaciones básicas
    const [totalStats, salesByStatus, salesByStore, topProducts] =
      await Promise.all([
        prisma.sale.aggregate({
          where: whereClause,
          _count: { id: true },
          _sum: { total: true },
          _avg: { total: true },
        }),
        prisma.sale.groupBy({
          by: ['status'],
          where: whereClause,
          _count: { id: true },
          _sum: { total: true },
        }),
        prisma.sale.groupBy({
          by: ['storeId'],
          where: whereClause,
          _count: { id: true },
          _sum: { total: true },
        }),
        prisma.saleItem.groupBy({
          by: ['productId'],
          where: {
            sale: whereClause,
            isDeleted: false,
          },
          _sum: {
            quantity: true,
            subtotal: true,
          },
          orderBy: {
            _sum: {
              subtotal: 'desc',
            },
          },
          take: 10,
        }),
      ]);

    // Obtener información de tiendas y productos (siempre de la organización)
    const storeIds = salesByStore.map((item) => item.storeId);
    const stores = await prisma.store.findMany({
      where: { id: { in: storeIds }, organizationId: orgId },
      select: { id: true, name: true },
    });

    const productIds = topProducts.map((item) => item.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, organizationId: orgId },
      select: { id: true, name: true },
    });

    const storeMap = new Map(stores.map((s) => [s.id, s.name]));
    const productMap = new Map(products.map((p) => [p.id, p.name]));

    return {
      status: 200,
      message: 'Analíticas de ventas obtenidas exitosamente',
      data: {
        totalSales: totalStats._count.id,
        totalRevenue: Number(totalStats._sum.total ?? 0),
        averageSaleAmount: Number(totalStats._avg.total ?? 0),
        salesByStatus: salesByStatus.map((item) => ({
          status: item.status,
          count: item._count.id,
          total: Number(item._sum.total ?? 0),
        })),
        salesByStore: salesByStore.map((item) => ({
          storeId: item.storeId,
          storeName: storeMap.get(item.storeId) || 'Tienda desconocida',
          count: item._count.id,
          total: Number(item._sum.total ?? 0),
        })),
        topProducts: topProducts.map((item) => ({
          productId: item.productId,
          productName: productMap.get(item.productId) || 'Producto desconocido',
          quantity: item._sum.quantity || 0,
          revenue: Number(item._sum.subtotal ?? 0),
        })),
        dailySales: [], // Se puede implementar agregación por fecha si es necesario
      },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching sales analytics:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

const listPendingSales = async (
  actor: Actor,
  storeId: string | undefined,
  overdueOnly: boolean,
  pagination: PaginationInput
): Promise<ActionResponse<Serialized<Sale>[] | null>> => {
  try {
    const store = idSchema.optional().safeParse(storeId);
    if (!store.success) return invalidInput('ID de tienda inválido');
    const page = pageArgs(pagination);
    if (!page) return invalidInput('Paginación inválida');
    const scopedStore = scopedStoreId(actor, store.data);

    const whereClause: Prisma.SaleWhereInput = {
      organizationId: actor.organizationId,
      isDeleted: false,
      ...(overdueOnly ? overdueWhere() : { status: { in: AS_CREDIT } }),
      ...(scopedStore ? { storeId: scopedStore } : {}),
    };

    const sales = await prisma.sale.findMany({
      where: whereClause,
      include: saleInclude,
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      ...page,
    });

    return {
      status: 200,
      message: overdueOnly
        ? 'Ventas vencidas obtenidas exitosamente'
        : 'Ventas pendientes obtenidas exitosamente',
      data: serializeDecimals(sales),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching pending sales:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// GET PENDING SALES
export const getPendingSales = async (
  storeId?: string,
  pagination?: PaginationInput
): Promise<ActionResponse<Serialized<Sale>[] | null>> => {
  try {
    return await listPendingSales(await requireActor(), storeId, false, pagination);
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

// GET OVERDUE SALES
export const getOverdueSales = async (
  storeId?: string,
  pagination?: PaginationInput
): Promise<ActionResponse<Serialized<Sale>[] | null>> => {
  try {
    return await listPendingSales(await requireActor(), storeId, true, pagination);
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};
