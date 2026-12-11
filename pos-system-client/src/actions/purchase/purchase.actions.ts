'use server';

import { MembershipRole, Prisma, Purchase } from '@pos/core/prisma/client';
import {
  cancelPurchase as cancelPurchaseRecord,
  createPurchase as createPurchaseRecord,
  findPurchase,
  findPurchases,
  PURCHASE_NOT_FOUND_MESSAGE,
  receivePurchase as receivePurchaseRecord,
  type PurchaseWithRelations,
} from '@pos/core/purchases';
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
import { isTransactionConflict, ruleResponse, TRANSACTION_OPTIONS, transactionConflictResponse } from '../transaction-errors';
import {
  cancelReasonSchema,
  createPurchaseInputSchema,
  purchaseFiltersSchema,
  type CreatePurchaseInput,
  type PurchaseFiltersInput,
} from './purchase.schemas';

// Purchases are administration only (lib/rbac.ts): the admin has no
// purchases screen and does not need them to sell. Their rules live in
// `@pos/core/purchases`, shared with the API.
const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const purchaseNotFound = () => ({ status: 404, message: PURCHASE_NOT_FOUND_MESSAGE, data: null }) as const;
const invalidPurchaseId = () => invalidInput('ID de compra es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error) ?? ruleResponse(error);
  if (denied) return denied;
  if (isTransactionConflict(error)) return transactionConflictResponse();
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return { status: 409, message: 'Ya existe una compra con ese número', data: null } as const;
    if (error.code === 'P2003') {
      return { status: 400, message: 'Una de las referencias especificadas no existe', data: null } as const;
    }
    if (error.code === 'P2025') return purchaseNotFound();
  }
  return internalError();
};

// ===========================
// PURCHASE ACTIONS
// ===========================

// CREATE: number, purchase and items share a transaction and its advisory lock.
export const createPurchase = async (
  purchaseData: CreatePurchaseInput['purchaseData'],
  purchaseItems: CreatePurchaseInput['purchaseItems']
): Promise<ActionResponse<Serialized<Purchase> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createPurchaseInputSchema.safeParse({ purchaseData, purchaseItems });
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const { purchaseData: data, purchaseItems: items } = parsed.data;

    const newPurchase = await prisma.$transaction(
      (tx) =>
        createPurchaseRecord(tx, actor, {
          supplierId: data.supplierId,
          purchaseDate: data.purchaseDate,
          notes: data.notes,
          items,
        }),
      TRANSACTION_OPTIONS
    );

    return { status: 201, message: 'Compra creada exitosamente', data: serializeDecimals(newPurchase) };
  } catch (error) {
    return handleError(error, 'creating purchase');
  }
};

// GET MANY
export const getPurchases = async (
  filters?: PurchaseFiltersInput,
  includeDeleted: boolean = false,
  pagination?: PaginationInput
): Promise<ActionResponse<{ purchases: Serialized<Purchase>[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedFilters = purchaseFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput();

    const { purchases, total } = await findPurchases(prisma, actor, parsedFilters.data ?? {}, {
      page: parsedPagination.data?.page ?? 1,
      limit: parsedPagination.data?.limit ?? 50,
      includeDeleted: includeDeleted === true,
    });

    return {
      status: 200,
      message: 'Compras obtenidas exitosamente',
      data: { purchases: serializeDecimals(purchases), total },
    };
  } catch (error) {
    return handleError(error, 'fetching purchases');
  }
};

// GET BY ID
export const getPurchaseById = async (
  purchaseId: string
): Promise<ActionResponse<Serialized<PurchaseWithRelations> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(purchaseId);
    if (!id.success) return invalidPurchaseId();

    const purchase = await findPurchase(prisma, actor, id.data);
    if (!purchase) return purchaseNotFound();

    return {
      status: 200,
      message: 'Compra obtenida exitosamente',
      data: serializeDecimals(purchase) as unknown as Serialized<PurchaseWithRelations>,
    };
  } catch (error) {
    return handleError(error, 'fetching purchase');
  }
};

// RECEIVE: only a pending purchase; every item adds an Entrada of stock.
export const receivePurchase = async (purchaseId: string): Promise<ActionResponse<Serialized<Purchase> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(purchaseId);
    if (!id.success) return invalidPurchaseId();

    const receivedPurchase = await prisma.$transaction(
      (tx) => receivePurchaseRecord(tx, actor, id.data),
      TRANSACTION_OPTIONS
    );

    return {
      status: 200,
      message: 'Compra recibida exitosamente. El inventario ha sido actualizado.',
      data: serializeDecimals(receivedPurchase),
    };
  } catch (error) {
    return handleError(error, 'receiving purchase');
  }
};

// CANCEL: only a pending purchase. A received one is undone with a Salida or an Ajuste.
export const cancelPurchase = async (
  purchaseId: string,
  reason?: string
): Promise<ActionResponse<Serialized<Purchase> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(purchaseId);
    if (!id.success) return invalidPurchaseId();
    const cancelReason = cancelReasonSchema.safeParse(reason);
    if (!cancelReason.success) return invalidInput(firstIssue(cancelReason.error));

    const cancelledPurchase = await prisma.$transaction(
      (tx) => cancelPurchaseRecord(tx, actor, id.data, cancelReason.data),
      TRANSACTION_OPTIONS
    );

    return { status: 200, message: 'Compra cancelada exitosamente', data: serializeDecimals(cancelledPurchase) };
  } catch (error) {
    return handleError(error, 'cancelling purchase');
  }
};
