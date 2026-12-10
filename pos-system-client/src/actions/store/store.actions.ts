'use server';

import { MembershipRole, Store, Prisma } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import {
  createStoreInputSchema,
  updateStoreInputSchema,
  type CreateStoreInput,
  type UpdateStoreInput,
} from './store.schemas';
import { createStoreWithDefaultCashRegister } from './store-create';
import { prisma } from '../utils';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidStoreId = () => invalidInput('ID de la tienda es requerido');
const duplicateName = () =>
  ({ status: 409, message: 'Ya existe una tienda con ese nombre en la organización', data: null }) as const;
const storeNotFound = () => ({ status: 404, message: 'Tienda no encontrada', data: null }) as const;

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return duplicateName();
    if (error.code === 'P2025') return storeNotFound();
    if (error.code === 'P2003') {
      return { status: 409, message: 'No se puede eliminar la tienda debido a relaciones existentes', data: null } as const;
    }
  }
  return internalError();
};

// CREATE (OWNER)
export const createStore = async (input: CreateStoreInput): Promise<ActionResponse<Store | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createStoreInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const existingStore = await prisma.store.findFirst({
      where: { organizationId: actor.organizationId, name: parsed.data.name, isDeleted: false },
      select: { id: true },
    });
    if (existingStore) return duplicateName();

    // Store and its "Caja principal" are created together or not at all.
    const newStore = await createStoreWithDefaultCashRegister(prisma, {
      ...parsed.data,
      organizationId: actor.organizationId,
      lastSaleNumber: 0,
    });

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
    const isOwner = actor.role === MembershipRole.OWNER;

    const whereClause: Prisma.StoreWhereInput = {
      organizationId: actor.organizationId,
      isDeleted: isOwner && includeDeleted === true ? undefined : false,
    };
    if (!isOwner) whereClause.isActive = true;
    else if (typeof isActive === 'boolean') whereClause.isActive = isActive;

    const stores = await prisma.store.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
    });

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

    const store = await prisma.store.findFirst({
      where: {
        id: id.data,
        organizationId: actor.organizationId,
        isDeleted: false,
        ...(actor.role === MembershipRole.OWNER ? {} : { isActive: true }),
      },
    });
    if (!store) return storeNotFound();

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

    const where = { id: id.data, organizationId: actor.organizationId, isDeleted: false };
    const existing = await prisma.store.findFirst({ where, select: { id: true, name: true } });
    if (!existing) return storeNotFound();

    if (parsed.data.name && parsed.data.name !== existing.name) {
      const duplicate = await prisma.store.findFirst({
        where: { organizationId: actor.organizationId, name: parsed.data.name, isDeleted: false, id: { not: id.data } },
        select: { id: true },
      });
      if (duplicate) return duplicateName();
    }

    const updatedStore = await prisma.store.update({
      where,
      data: { ...parsed.data, updatedAt: new Date() },
    });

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

    const where = { id: id.data, organizationId: actor.organizationId, isDeleted: false };
    const existing = await prisma.store.findFirst({ where, select: { id: true } });
    if (!existing) return storeNotFound();

    const salesCount = await prisma.sale.count({
      where: { storeId: id.data, organizationId: actor.organizationId },
    });
    if (salesCount > 0) {
      return {
        status: 409,
        message: `No se puede eliminar la tienda. Tiene ${salesCount} venta(s) asociada(s)`,
        data: null,
      };
    }

    await prisma.store.update({
      where,
      data: { isDeleted: true, deletedAt: new Date(), isActive: false, updatedAt: new Date() },
    });

    return { status: 200, message: 'Tienda eliminada (soft) exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'soft deleting store');
  }
};
