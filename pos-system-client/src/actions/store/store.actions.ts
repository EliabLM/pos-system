'use server';

import { MembershipRole, Store, Prisma } from '@pos/core/prisma/client';
import { RuleError } from '@pos/core/errors';
import {
  createStore as createStoreRecord,
  deleteStore,
  findStores,
  getStore,
  updateStore as updateStoreRecord,
  STORE_NOT_FOUND_MESSAGE,
  DUPLICATE_STORE_NAME_MESSAGE,
} from '@pos/core/stores';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { ruleErrorResponse } from '../transaction-errors';
import {
  createStoreInputSchema,
  updateStoreInputSchema,
  type CreateStoreInput,
  type UpdateStoreInput,
} from './store.schemas';
import { prisma } from '../utils';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidStoreId = () => invalidInput('ID de la tienda es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return { status: 409, message: DUPLICATE_STORE_NAME_MESSAGE, data: null } as const;
    if (error.code === 'P2025') return { status: 404, message: STORE_NOT_FOUND_MESSAGE, data: null } as const;
    if (error.code === 'P2003') {
      return { status: 409, message: 'No se puede eliminar la tienda debido a relaciones existentes', data: null } as const;
    }
  }
  return internalError();
};

// CREATE (OWNER): the store and its "Caja principal" are created together or not at all.
export const createStore = async (input: CreateStoreInput): Promise<ActionResponse<Store | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createStoreInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const newStore = await createStoreRecord(prisma, actor, parsed.data);

    return { status: 201, message: 'Tienda creada exitosamente', data: newStore };
  } catch (error) {
    return handleError(error, 'creating store');
  }
};

// GET MANY (any member: the admin picks a store while selling, only active ones)
export const getStores = async (
  isActive?: boolean,
  includeDeleted: boolean = false
): Promise<ActionResponse<Store[] | null>> => {
  try {
    const actor = await requireActor();
    const stores = await findStores(prisma, actor, { isActive, includeDeleted: includeDeleted === true });

    return { status: 200, message: 'Tiendas obtenidas exitosamente', data: stores };
  } catch (error) {
    return handleError(error, 'fetching stores');
  }
};

// GET ONE (any member; the admin only sees active stores)
export const getStoreById = async (storeId: string): Promise<ActionResponse<Store | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(storeId);
    if (!id.success) return invalidStoreId();

    const store = await getStore(prisma, actor, id.data);

    return { status: 200, message: 'Tienda obtenida exitosamente', data: store };
  } catch (error) {
    return handleError(error, 'fetching store');
  }
};

// UPDATE (OWNER)
export const updateStore = async (
  storeId: string,
  input: UpdateStoreInput
): Promise<ActionResponse<Store | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(storeId);
    if (!id.success) return invalidStoreId();
    const parsed = updateStoreInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const updatedStore = await updateStoreRecord(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Tienda actualizada exitosamente', data: updatedStore };
  } catch (error) {
    return handleError(error, 'updating store');
  }
};

// SOFT DELETE (OWNER)
export const softDeleteStore = async (storeId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(storeId);
    if (!id.success) return invalidStoreId();

    await deleteStore(prisma, actor, id.data);

    return { status: 200, message: 'Tienda eliminada (soft) exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'soft deleting store');
  }
};
