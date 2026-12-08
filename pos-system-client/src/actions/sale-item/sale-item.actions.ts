'use server';

import { SaleItem, MembershipRole } from '@/generated/prisma/client';
import { ActionResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import { scopedStoreId } from '../common.schemas';
import { idSchema, type SaleItemInput, type UpdateSaleItemInput } from '../sale/sale.schemas';
import { saleItemInclude } from './sale-item.include';
import {
  addSaleItemForActor,
  deleteSaleItemForActor,
  updateSaleItemForActor,
} from './sale-item-transaction';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidInput = (message: string) => ({ status: 400, message, data: null }) as const;

// ===========================
// SALE ITEM ACTIONS
// ===========================

// ADD SALE ITEM
export const addSaleItem = async (
  saleId: string,
  itemInput: SaleItemInput
): Promise<ActionResponse<Serialized<SaleItem> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return await addSaleItemForActor(prisma, actor, saleId, itemInput);
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error adding sale item:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// UPDATE SALE ITEM
export const updateSaleItem = async (
  itemId: string,
  updateInput: UpdateSaleItemInput
): Promise<ActionResponse<Serialized<SaleItem> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return await updateSaleItemForActor(prisma, actor, itemId, updateInput);
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error updating sale item:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// DELETE SALE ITEM
export const deleteSaleItem = async (itemId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return await deleteSaleItemForActor(prisma, actor, itemId);
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error deleting sale item:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// GET SALE ITEMS BY SALE ID
export const getSaleItemsBySaleId = async (
  saleIdInput: string
): Promise<ActionResponse<Serialized<SaleItem>[] | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(saleIdInput);
    if (!id.success) return invalidInput('ID de venta es requerido');
    const storeId = scopedStoreId(actor);

    const items = await prisma.saleItem.findMany({
      where: {
        saleId: id.data,
        isDeleted: false,
        // El administrador solo ve ítems de ventas de su tienda asignada.
        sale: { organizationId: actor.organizationId, isDeleted: false, ...(storeId ? { storeId } : {}) },
      },
      include: saleItemInclude,
      orderBy: { createdAt: 'asc' },
    });

    return {
      status: 200,
      message: 'Artículos de venta obtenidos exitosamente',
      data: serializeDecimals(items),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching sale items:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
