'use server';

import {
  createSeller as createSellerInCore,
  deleteSeller as deleteSellerInCore,
  updateSeller as updateSellerInCore,
} from '@pos/core/catalog-writes';
import { MembershipRole, Seller } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { findActiveSellers, findSellers } from '@pos/core/catalogs';
import { prisma } from '../utils';
import {
  firstIssue,
  idSchema,
  internalError,
  invalidInput,
  paginationSchema,
  type PaginationInput,
} from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import {
  createSellerInputSchema,
  sellerFiltersSchema,
  updateSellerInputSchema,
  type CreateSellerInput,
  type SellerFiltersInput,
  type UpdateSellerInput,
} from './seller.schemas';

/**
 * Sellers (#75): people a sale is attributed to. A seller may be linked to an
 * account (every OWNER/ADMIN has its own) or created by the owner without one.
 * Only the owner manages them; an ADMIN only reads active sellers to choose
 * one when selling.
 */
const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const handleError = (error: unknown, context: string) => {
  const refused = actorErrorResponse(error) ?? ruleResponse(error);
  if (refused) return refused;
  console.error(`Error ${context}:`, error);
  return internalError();
};

// ===========================
// SELLER ACTIONS
// ===========================

// CREATE (owner only)
export const createSeller = async (
  input: CreateSellerInput
): Promise<ActionResponse<Seller | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createSellerInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const seller = await createSellerInCore(prisma, actor, parsed.data);

    return { status: 201, message: 'Vendedor creado exitosamente', data: seller };
  } catch (error) {
    return handleError(error, 'creando vendedor');
  }
};

// GET MANY (owner only: management screen, includes inactive sellers)
export const getSellers = async (
  filters?: SellerFiltersInput,
  pagination?: PaginationInput
): Promise<ActionResponse<{ sellers: Seller[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedFilters = sellerFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput();

    const data = await findSellers(prisma, actor, parsedFilters.data ?? {}, {
      page: parsedPagination.data?.page ?? 1,
      limit: parsedPagination.data?.limit ?? 200,
    });

    return { status: 200, message: 'Vendedores obtenidos exitosamente', data };
  } catch (error) {
    return handleError(error, 'obteniendo vendedores');
  }
};

// GET ACTIVE (owner and admin: selector of the sale)
export const getActiveSellers = async (): Promise<ActionResponse<Seller[] | null>> => {
  try {
    const actor = await requireActor();
    const sellers = await findActiveSellers(prisma, actor);
    return { status: 200, message: 'Vendedores activos obtenidos exitosamente', data: sellers };
  } catch (error) {
    return handleError(error, 'obteniendo vendedores activos');
  }
};

// GET MY OWN (the seller of the account that registers the quick sale)
export const getMySeller = async (): Promise<ActionResponse<Seller | null>> => {
  try {
    const actor = await requireActor();
    const seller = await prisma.seller.findFirst({
      where: {
        organizationId: actor.organizationId,
        userId: actor.userId,
        isActive: true,
        isDeleted: false,
      },
    });
    if (!seller) {
      return {
        status: 404,
        message: 'Tu usuario no tiene un vendedor propio. Pide al propietario que lo cree',
        data: null,
      };
    }
    return { status: 200, message: 'Vendedor propio obtenido exitosamente', data: seller };
  } catch (error) {
    return handleError(error, 'obteniendo el vendedor propio');
  }
};

// UPDATE / ACTIVATE / DEACTIVATE (owner only; account-linked sellers are read-only)
export const updateSeller = async (
  sellerId: string,
  input: UpdateSellerInput
): Promise<ActionResponse<Seller | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(sellerId);
    if (!id.success) return invalidInput('ID de vendedor es requerido');
    const parsed = updateSellerInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const seller = await updateSellerInCore(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Vendedor actualizado exitosamente', data: seller };
  } catch (error) {
    return handleError(error, 'actualizando vendedor');
  }
};

// DELETE (owner only; soft delete, past sales keep the seller)
export const deleteSeller = async (sellerId: string): Promise<ActionResponse<null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(sellerId);
    if (!id.success) return invalidInput('ID de vendedor es requerido');

    await deleteSellerInCore(prisma, actor, id.data);

    return { status: 200, message: 'Vendedor eliminado exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'eliminando vendedor');
  }
};
