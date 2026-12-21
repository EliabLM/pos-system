'use server';

import { MembershipRole, StockMovement } from '@pos/core/prisma/client';
import {
  deleteLastStockMovement,
  findStockMovement,
  findStockMovements,
  readStockMovement,
  recordStockMovements,
  type StockMovementDetail,
  type StockMovementWithRelations,
} from '@pos/core/stock-movements';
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
import {
  isTransactionConflict,
  ruleResponse,
  transactionConflictResponse,
  TRANSACTION_OPTIONS,
} from '../transaction-errors';
import {
  createStockMovementInputSchema,
  stockMovementFiltersSchema,
  type CreateStockMovementInput,
  type StockMovementFiltersInput,
} from './stock-movement.schemas';

type StockMovementDialogData = StockMovementWithRelations & Pick<StockMovementDetail, 'source' | 'deletion'>;

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidMovementId = () => invalidInput('ID del movimiento de stock es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  const rule = ruleResponse(error);
  if (rule) return rule;
  if (isTransactionConflict(error)) return transactionConflictResponse();
  console.error(`Error ${context}:`, error);
  return internalError();
};

export const createStockMovement = async (
  input: CreateStockMovementInput
): Promise<ActionResponse<Serialized<StockMovementWithRelations> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createStockMovementInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const { productId, quantity, type, reason, reference, storeId } = parsed.data;

    const [recorded] = await prisma.$transaction(
      (tx) => recordStockMovements(tx, actor, { type, items: [{ productId, quantity }], reason, reference, storeId }),
      TRANSACTION_OPTIONS
    );
    if (!recorded) return internalError();
    const created = await findStockMovement(prisma, actor, recorded.id);
    return { status: 201, message: 'Movimiento de stock creado exitosamente', data: serializeDecimals(created) };
  } catch (error) {
    return handleError(error, 'creating stock movement');
  }
};

export const getStockMovements = async (
  filters?: StockMovementFiltersInput,
  pagination?: PaginationInput
): Promise<ActionResponse<{ movements: StockMovement[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedFilters = stockMovementFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput('Filtros inválidos');

    const found = await findStockMovements(prisma, actor, parsedFilters.data ?? {}, {
      page: parsedPagination.data?.page || 1,
      limit: parsedPagination.data?.limit || 50,
    });
    return {
      status: 200,
      message: 'Movimientos de stock obtenidos exitosamente',
      data: serializeDecimals(found),
    };
  } catch (error) {
    return handleError(error, 'fetching stock movements');
  }
};

export const getStockMovementById = async (
  movementId: string
): Promise<ActionResponse<Serialized<StockMovementDialogData> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(movementId);
    if (!id.success) return invalidMovementId();

    const { source, deletion } = await readStockMovement(prisma, actor, id.data);
    const movement = await findStockMovement(prisma, actor, id.data);
    return {
      status: 200,
      message: 'Movimiento de stock obtenido exitosamente',
      data: movement && serializeDecimals({ ...movement, source, deletion }),
    };
  } catch (error) {
    return handleError(error, 'fetching stock movement');
  }
};

export const deleteStockMovement = async (
  movementId: string
): Promise<ActionResponse<{ productId: string; currentStock: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(movementId);
    if (!id.success) return invalidMovementId();

    const data = await deleteLastStockMovement(prisma, actor, id.data);
    return { status: 200, message: 'Movimiento borrado', data };
  } catch (error) {
    return handleError(error, 'deleting stock movement');
  }
};
