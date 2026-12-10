'use server';

import { MembershipRole, Prisma } from '@pos/core/prisma/client';
import type { CashRegister, Store } from '@pos/core/prisma/client';
import {
  createCashRegister as createCashRegisterRecord,
  findCashRegisters,
  updateCashRegister as updateCashRegisterRecord,
  CASH_REGISTER_NOT_FOUND_MESSAGE,
  DUPLICATE_CASH_REGISTER_NAME_MESSAGE,
} from '@pos/core/cash-registers';
import { RuleError } from '@pos/core/errors';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { ruleErrorResponse } from '../transaction-errors';
import {
  createCashRegisterInputSchema,
  updateCashRegisterInputSchema,
  type CreateCashRegisterInput,
  type UpdateCashRegisterInput,
} from './cash-register.schemas';
import { prisma } from '../utils';

/**
 * Cajas (GLOSSARY.md): the owner manages every caja of the organization; an
 * ADMIN only reads the cajas of its assigned store and cannot change them.
 * The rules live in `@pos/core/cash-registers`.
 */

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

/** A caja always comes with its store's name so the list reads without extra queries. */
export type CashRegisterWithStore = CashRegister & { store: Pick<Store, 'id' | 'name'> };

const invalidCashRegisterId = () => invalidInput('ID de la caja es requerido');

const handleError = (error: unknown, context: string): ActionResponse<null> => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return { status: 409, message: DUPLICATE_CASH_REGISTER_NAME_MESSAGE, data: null };
    if (error.code === 'P2025') return { status: 404, message: CASH_REGISTER_NOT_FOUND_MESSAGE, data: null };
  }
  return internalError();
};

// GET MANY (any member: the owner filters by store, the admin sees only its own store)
export const getCashRegisters = async (
  storeId?: string
): Promise<ActionResponse<CashRegisterWithStore[] | null>> => {
  try {
    const actor = await requireActor();

    let requested: string | undefined;
    if (actor.role === MembershipRole.OWNER && storeId !== undefined) {
      const parsed = idSchema.safeParse(storeId);
      if (!parsed.success) return invalidInput('ID de la tienda es requerido');
      requested = parsed.data;
    }

    const registers = await findCashRegisters(prisma, actor, requested);

    return { status: 200, message: 'Cajas obtenidas exitosamente', data: registers };
  } catch (error) {
    return handleError(error, 'fetching cash registers');
  }
};

// CREATE (OWNER): the admin gets 403 from requireActor before touching the DB
export const createCashRegister = async (
  input: CreateCashRegisterInput
): Promise<ActionResponse<CashRegister | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createCashRegisterInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const register = await createCashRegisterRecord(prisma, actor, parsed.data);

    return { status: 201, message: 'Caja creada exitosamente', data: register };
  } catch (error) {
    return handleError(error, 'creating cash register');
  }
};

// UPDATE (OWNER): rename and/or deactivate a caja; a caja is never deleted
export const updateCashRegister = async (
  cashRegisterId: string,
  input: UpdateCashRegisterInput
): Promise<ActionResponse<CashRegister | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(cashRegisterId);
    if (!id.success) return invalidCashRegisterId();
    const parsed = updateCashRegisterInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const register = await updateCashRegisterRecord(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Caja actualizada exitosamente', data: register };
  } catch (error) {
    return handleError(error, 'updating cash register');
  }
};
