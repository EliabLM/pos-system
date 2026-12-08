'use server';

import { MembershipRole, Prisma } from '@/generated/prisma/client';
import type { CashRegister, Store } from '@/generated/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { firstIssue, idSchema, internalError, invalidInput, requireAssignedStore } from '../common.schemas';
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
 */

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

/** A caja always comes with its store's name so the list reads without extra queries. */
export type CashRegisterWithStore = CashRegister & { store: Pick<Store, 'id' | 'name'> };

const invalidCashRegisterId = () => invalidInput('ID de la caja es requerido');
const duplicateName = () =>
  ({ status: 409, message: 'Ya existe una caja con ese nombre en esta tienda', data: null }) as const;
const cashRegisterNotFound = () => ({ status: 404, message: 'Caja no encontrada', data: null }) as const;
const storeNotFound = () => ({ status: 404, message: 'Tienda no encontrada', data: null }) as const;

const handleError = (error: unknown, context: string): ActionResponse<null> => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return duplicateName();
    if (error.code === 'P2025') return cashRegisterNotFound();
  }
  return internalError();
};

const withStore = { store: { select: { id: true, name: true } } } satisfies Prisma.CashRegisterInclude;

// GET MANY (any member: the owner filters by store, the admin sees only its own store)
export const getCashRegisters = async (
  storeId?: string
): Promise<ActionResponse<CashRegisterWithStore[] | null>> => {
  try {
    const actor = await requireActor();

    // The admin never chooses the store: it is the one assigned to its membership.
    let scope: string | undefined;
    if (actor.role === MembershipRole.ADMIN) {
      scope = requireAssignedStore(actor);
    } else if (storeId !== undefined) {
      const parsed = idSchema.safeParse(storeId);
      if (!parsed.success) return invalidInput('ID de la tienda es requerido');
      scope = parsed.data;
    }

    const registers = await prisma.cashRegister.findMany({
      where: {
        organizationId: actor.organizationId,
        isDeleted: false,
        // Registers of a soft-deleted store are gone with it from every screen.
        store: { isDeleted: false },
        ...(scope ? { storeId: scope } : {}),
      },
      include: withStore,
      orderBy: [{ storeId: 'asc' }, { name: 'asc' }],
    });

    return { status: 200, message: 'Cajas obtenidas exitosamente', data: registers };
  } catch (error) {
    return handleError(error, 'fetching cash registers');
  }
};

// GET ONE (the owner reads any caja of the organization; the admin only its own store's)
export const getCashRegisterById = async (cashRegisterId: string): Promise<ActionResponse<CashRegisterWithStore | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(cashRegisterId);
    if (!id.success) return invalidCashRegisterId();

    const register = await prisma.cashRegister.findFirst({
      where: {
        id: id.data,
        organizationId: actor.organizationId,
        isDeleted: false,
        store: { isDeleted: false },
        ...(actor.role === MembershipRole.ADMIN ? { storeId: requireAssignedStore(actor) } : {}),
      },
      include: withStore,
    });
    if (!register) return cashRegisterNotFound();

    return { status: 200, message: 'Caja obtenida exitosamente', data: register };
  } catch (error) {
    return handleError(error, 'fetching cash register');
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

    const store = await prisma.store.findFirst({
      where: { id: parsed.data.storeId, organizationId: actor.organizationId, isDeleted: false },
      select: { id: true },
    });
    if (!store) return storeNotFound();

    const duplicate = await prisma.cashRegister.findFirst({
      where: { storeId: store.id, organizationId: actor.organizationId, name: parsed.data.name, isDeleted: false },
      select: { id: true },
    });
    if (duplicate) return duplicateName();

    const register = await prisma.cashRegister.create({
      data: { organizationId: actor.organizationId, storeId: store.id, name: parsed.data.name },
    });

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

    const where = { id: id.data, organizationId: actor.organizationId, isDeleted: false };
    const existing = await prisma.cashRegister.findFirst({ where, select: { id: true, storeId: true, name: true } });
    if (!existing) return cashRegisterNotFound();

    if (parsed.data.name && parsed.data.name !== existing.name) {
      const duplicate = await prisma.cashRegister.findFirst({
        where: {
          storeId: existing.storeId,
          organizationId: actor.organizationId,
          name: parsed.data.name,
          isDeleted: false,
          id: { not: id.data },
        },
        select: { id: true },
      });
      if (duplicate) return duplicateName();
    }

    const register = await prisma.cashRegister.update({ where, data: { ...parsed.data } });

    return { status: 200, message: 'Caja actualizada exitosamente', data: register };
  } catch (error) {
    return handleError(error, 'updating cash register');
  }
};
