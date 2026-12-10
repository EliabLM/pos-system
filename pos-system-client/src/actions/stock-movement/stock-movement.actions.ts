'use server';

import { MembershipRole, Prisma, StockMovement } from '@pos/core/prisma/client';
import { ActionResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import {
  firstIssue,
  idSchema,
  internalError,
  invalidInput,
  paginationSchema,
  type PaginationInput,
} from '../common.schemas';
import { isTransactionConflict, transactionConflictResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
import { auditStockAdjustment, recordStockMovement, StockMovementError } from './record-stock-movement';
import { stockMovementInclude, type StockMovementWithRelations } from './stock-movement.include';
import { STOCK_MOVEMENT_ORDER } from './stock-movement-list';
import {
  createStockMovementInputSchema,
  stockMovementFiltersSchema,
  type CreateStockMovementInput,
  type StockMovementFiltersInput,
} from './stock-movement.schemas';

/** Inventory (movements, summaries, analytics) is OWNER only, reads included. */
const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const movementNotFound = () =>
  ({ status: 404, message: 'Movimiento de stock no encontrado', data: null }) as const;
const invalidMovementId = () => invalidInput('ID del movimiento de stock es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  return internalError();
};

const storeBelongsTo = async (storeId: string, organizationId: string) =>
  !!(await prisma.store.findFirst({
    where: { id: storeId, organizationId, isDeleted: false },
    select: { id: true },
  }));

// CREATE
export const createStockMovement = async (
  input: CreateStockMovementInput
): Promise<ActionResponse<StockMovement | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createStockMovementInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const movement = parsed.data;

    if (movement.storeId && !(await storeBelongsTo(movement.storeId, actor.organizationId))) {
      return invalidInput('La tienda especificada no existe');
    }

    const created = await prisma.$transaction(async (tx) => {
      const recorded = await recordStockMovement(tx, actor.organizationId, actor.userId, movement);
      await auditStockAdjustment(tx, actor, recorded);
      return recorded;
    }, TRANSACTION_OPTIONS);
    return { status: 201, message: 'Movimiento de stock creado exitosamente', data: serializeDecimals(created) };
  } catch (error) {
    if (error instanceof StockMovementError) return invalidInput(error.message);
    if (isTransactionConflict(error)) return transactionConflictResponse();
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return invalidInput('Una de las referencias especificadas no existe');
    }
    return handleError(error, 'creating stock movement');
  }
};

// GET MANY
export const getStockMovements = async (
  filters?: StockMovementFiltersInput,
  pagination?: PaginationInput
): Promise<ActionResponse<{ movements: StockMovement[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedFilters = stockMovementFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput('Filtros inválidos');
    const f = parsedFilters.data;

    const whereClause: Prisma.StockMovementWhereInput = {
      organizationId: actor.organizationId,
    };
    if (f?.productId) whereClause.productId = f.productId;
    if (f?.type) whereClause.type = f.type;
    if (f?.userId) whereClause.userId = f.userId;
    if (f?.storeId) whereClause.storeId = f.storeId;
    if (f?.dateFrom || f?.dateTo) {
      whereClause.createdAt = {};
      if (f.dateFrom) whereClause.createdAt.gte = f.dateFrom;
      if (f.dateTo) whereClause.createdAt.lte = f.dateTo;
    }
    if (f?.search) {
      whereClause.OR = [
        { reason: { contains: f.search, mode: 'insensitive' } },
        { reference: { contains: f.search, mode: 'insensitive' } },
        { product: { name: { contains: f.search, mode: 'insensitive' } } },
      ];
    }

    const page = parsedPagination.data?.page || 1;
    const limit = parsedPagination.data?.limit || 50;

    const [total, movements] = await Promise.all([
      prisma.stockMovement.count({ where: whereClause }),
      prisma.stockMovement.findMany({
        where: whereClause,
        include: stockMovementInclude,
        orderBy: [...STOCK_MOVEMENT_ORDER],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      status: 200,
      message: 'Movimientos de stock obtenidos exitosamente',
      data: serializeDecimals({ movements, total }),
    };
  } catch (error) {
    return handleError(error, 'fetching stock movements');
  }
};

// GET ONE
export const getStockMovementById = async (
  movementId: string
): Promise<ActionResponse<Serialized<StockMovementWithRelations> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(movementId);
    if (!id.success) return invalidMovementId();

    const movement = await prisma.stockMovement.findFirst({
      where: { id: id.data, organizationId: actor.organizationId },
      include: stockMovementInclude,
    });
    if (!movement) return movementNotFound();

    return { status: 200, message: 'Movimiento de stock obtenido exitosamente', data: serializeDecimals(movement) };
  } catch (error) {
    return handleError(error, 'fetching stock movement');
  }
};
