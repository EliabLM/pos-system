'use server';

import { SalePayment } from '@pos/core/prisma/client';
import { ActionResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import {
  type SalePaymentInput,
  type UpdateSalePaymentInput,
} from '../sale/sale.schemas';
import {
  addSalePaymentForActor,
  deleteSalePaymentForActor,
  updateSalePaymentForActor,
} from './sale-payment-transaction';

export const addSalePayment = async (
  saleId: string,
  paymentInput: SalePaymentInput
): Promise<ActionResponse<Serialized<SalePayment> | null>> => {
  try {
    const actor = await requireActor();
    const result = await addSalePaymentForActor(prisma, actor, saleId, paymentInput);
    return { ...result, data: result.data ? serializeDecimals(result.data) : null };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error adding sale payment:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

export const updateSalePayment = async (
  paymentId: string,
  updateInput: UpdateSalePaymentInput
): Promise<ActionResponse<Serialized<SalePayment> | null>> => {
  try {
    const actor = await requireActor();
    const result = await updateSalePaymentForActor(prisma, actor, paymentId, updateInput);
    return { ...result, data: result.data ? serializeDecimals(result.data) : null };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error updating sale payment:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

export const deleteSalePayment = async (
  paymentId: string
): Promise<ActionResponse<{ saleId: string } | null>> => {
  try {
    const actor = await requireActor();
    return await deleteSalePaymentForActor(prisma, actor, paymentId);
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error deleting sale payment:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
