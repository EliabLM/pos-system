'use server';

import { SalePayment } from '@/generated/prisma/client';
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
  listSalePaymentsForActor,
  updateSalePaymentForActor,
} from './sale-payment-transaction';

// ===========================
// SALE PAYMENT ACTIONS
// ===========================
// Owner and administrator both register abonos (the administrator only on the
// sales of its store); the rules live in sale-payment-transaction.ts.

// ADD SALE PAYMENT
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

// UPDATE SALE PAYMENT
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

// DELETE SALE PAYMENT
export const deleteSalePayment = async (paymentId: string): Promise<ActionResponse> => {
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

// GET SALE PAYMENTS BY SALE ID
export const getSalePaymentsBySaleId = async (
  saleId: string
): Promise<ActionResponse<Serialized<SalePayment>[] | null>> => {
  try {
    const actor = await requireActor();
    const result = await listSalePaymentsForActor(prisma, actor, saleId);
    return { ...result, data: result.data ? serializeDecimals(result.data) : null };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching sale payments:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
