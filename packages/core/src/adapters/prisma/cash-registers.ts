import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { STORE_NOT_FOUND_MESSAGE } from './stores.js';
import { isUniqueViolation } from './unique-violation.js';

/**
 * Administration of the cajas, shared by the web and the API (ADR 0002):
 * - only the OWNER writes; an ADMIN only reads the cajas of its assigned store;
 * - the name is unique inside its store, and a caja never changes store;
 * - a caja is deactivated, never deleted: its shifts depend on it. There is no
 *   function here that deletes one;
 * - the cajas of a deleted store are gone with it.
 */
export const CASH_REGISTER_NOT_FOUND_MESSAGE = 'Caja no encontrada';
export const DUPLICATE_CASH_REGISTER_NAME_MESSAGE = 'Ya existe una caja con ese nombre en esta tienda';

const notFound = () => new RuleError('NOT_FOUND', CASH_REGISTER_NOT_FOUND_MESSAGE);
const duplicateName = () => new RuleError('CONFLICT', DUPLICATE_CASH_REGISTER_NAME_MESSAGE);

/** A caja always comes with its store's name so the list reads without extra queries. */
const withStore = { store: { select: { id: true, name: true } } } satisfies Prisma.CashRegisterInclude;

async function assertNameIsFree(
  db: Pick<PrismaClient, 'cashRegister'>,
  actor: Actor,
  storeId: string,
  name: string,
  exceptId?: string,
) {
  const taken = await db.cashRegister.findFirst({
    where: {
      storeId,
      organizationId: actor.organizationId,
      name,
      isDeleted: false,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (taken) throw duplicateName();
}

/** The cajas as the web reads them: the OWNER filters by store, an ADMIN only sees its own. */
export async function findCashRegisters(db: Pick<PrismaClient, 'cashRegister'>, actor: Actor, storeId?: string) {
  // The admin never chooses the store: it is the one assigned to its membership.
  if (actor.role !== 'OWNER' && !actor.storeId) throw new RuleError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  const scope = actor.role === 'OWNER' ? storeId : (actor.storeId ?? undefined);
  return db.cashRegister.findMany({
    where: {
      organizationId: actor.organizationId,
      isDeleted: false,
      store: { isDeleted: false },
      ...(scope ? { storeId: scope } : {}),
    },
    include: withStore,
    orderBy: [{ storeId: 'asc' }, { name: 'asc' }],
  });
}

export async function createCashRegister(
  db: Pick<PrismaClient, 'cashRegister' | 'store'>,
  actor: Actor,
  { storeId, name }: { storeId: string; name: string },
) {
  assertOwner(actor);
  const { organizationId } = actor;
  const store = await db.store.findFirst({
    where: { id: storeId, organizationId, isDeleted: false },
    select: { id: true, name: true },
  });
  if (!store) throw new RuleError('NOT_FOUND', STORE_NOT_FOUND_MESSAGE);
  await assertNameIsFree(db, actor, store.id, name);
  try {
    const register = await db.cashRegister.create({ data: { organizationId, storeId: store.id, name } });
    return { ...register, store };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

/** Renames, deactivates or reactivates a caja. */
export async function updateCashRegister(
  db: Pick<PrismaClient, 'cashRegister'>,
  actor: Actor,
  id: string,
  { name, isActive }: { name?: string | undefined; isActive?: boolean | undefined },
) {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.cashRegister.findFirst({
    where: { ...where, store: { isDeleted: false } },
    select: { storeId: true, name: true },
  });
  if (!existing) throw notFound();
  if (name && name !== existing.name) await assertNameIsFree(db, actor, existing.storeId, name, id);
  try {
    return await db.cashRegister.update({
      where,
      data: { ...(name === undefined ? {} : { name }), ...(isActive === undefined ? {} : { isActive }) },
      include: withStore,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}
