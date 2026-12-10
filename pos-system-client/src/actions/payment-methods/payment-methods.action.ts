'use server';

import {
  createPaymentMethod as createPaymentMethodInCore,
  deletePaymentMethod,
  updatePaymentMethod as updatePaymentMethodInCore,
} from '@pos/core/catalog-writes';
import { MembershipRole, PaymentMethod } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { findPaymentMethods } from '@pos/core/catalogs';
import { prisma } from '../utils';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import {
  createPaymentMethodInputSchema,
  updatePaymentMethodInputSchema,
  type CreatePaymentMethodInput,
  type UpdatePaymentMethodInput,
} from './payment-method.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidPaymentMethodId = () => invalidInput('ID del método de pago es requerido');

const handleError = (error: unknown, context: string) => {
  const refused = actorErrorResponse(error) ?? ruleResponse(error);
  if (refused) return refused;
  console.error(`Error ${context}:`, error);
  return internalError();
};

// CREATE
export const createPaymentMethod = async (
  input: CreatePaymentMethodInput
): Promise<ActionResponse<PaymentMethod | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createPaymentMethodInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const newPaymentMethod = await createPaymentMethodInCore(prisma, actor, parsed.data);

    return { status: 201, message: 'Método de pago creado exitosamente', data: newPaymentMethod };
  } catch (error) {
    return handleError(error, 'creating payment method');
  }
};

// GET MANY (any member: the admin picks one while selling, only active ones)
export const getPaymentMethods = async (isActive?: boolean): Promise<ActionResponse<PaymentMethod[] | null>> => {
  try {
    const actor = await requireActor();

    const status = typeof isActive === 'boolean' ? (isActive ? 'active' : 'inactive') : 'all';
    const paymentMethods = await findPaymentMethods(prisma, actor, { status });

    return { status: 200, message: 'Métodos de pago obtenidos exitosamente', data: paymentMethods };
  } catch (error) {
    return handleError(error, 'fetching payment methods');
  }
};

// UPDATE
export const updatePaymentMethod = async (
  paymentMethodId: string,
  input: UpdatePaymentMethodInput
): Promise<ActionResponse<PaymentMethod | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(paymentMethodId);
    if (!id.success) return invalidPaymentMethodId();
    const parsed = updatePaymentMethodInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const updated = await updatePaymentMethodInCore(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Método de pago actualizado exitosamente', data: updated };
  } catch (error) {
    return handleError(error, 'updating payment method');
  }
};

// SOFT DELETE
export const softDeletePaymentMethod = async (paymentMethodId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(paymentMethodId);
    if (!id.success) return invalidPaymentMethodId();

    await deletePaymentMethod(prisma, actor, id.data);

    return { status: 200, message: 'Método de pago eliminado (soft) exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'soft deleting payment method');
  }
};
