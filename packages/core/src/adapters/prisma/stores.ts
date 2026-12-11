import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { isUniqueViolation } from './unique-violation.js';

/**
 * Administration of the stores, shared by the web and the API (ADR 0002):
 * - only the OWNER writes; an ADMIN reads the active stores of the organization;
 * - a store is born with its "Caja principal", in the same transaction;
 * - the name is unique among the stores of the organization that were not deleted;
 * - the sale number prefix and counter are fixed once the store exists (the
 *   prefix is in every sale number);
 * - a store with sales is never deleted.
 *
 * They take the Prisma client of the entry, called after `requireActor()` in
 * the same async chain so the tenant reaches it (#26).
 */

/** Name of the caja every new store starts with (the owner can rename it). */
export const DEFAULT_CASH_REGISTER_NAME = 'Caja principal';

export const STORE_NOT_FOUND_MESSAGE = 'Tienda no encontrada';
export const DUPLICATE_STORE_NAME_MESSAGE = 'Ya existe una tienda con ese nombre en la organización';

/** Message shared by the flows that assign a store to a member (#93). */
export const STORE_NOT_AVAILABLE_MESSAGE = 'La tienda no existe, está inactiva o no es de tu organización';

/**
 * Store the OWNER may assign to a member: same organization, active and not
 * deleted. Invitations (#89) and user updates (#93) share this rule.
 */
export const findAssignableStore = (db: Pick<PrismaClient, 'store'>, storeId: string, organizationId: string) =>
  db.store.findFirst({
    where: { id: storeId, organizationId, isActive: true, isDeleted: false },
    select: { id: true, name: true },
  });

const notFound = () => new RuleError('NOT_FOUND', STORE_NOT_FOUND_MESSAGE);
const duplicateName = () => new RuleError('CONFLICT', DUPLICATE_STORE_NAME_MESSAGE);

export interface StoreChanges {
  name?: string | undefined;
  address?: string | undefined;
  description?: string | null | undefined;
  city?: string | null | undefined;
  department?: string | null | undefined;
  phone?: string | null | undefined;
  isActive?: boolean | undefined;
}

export interface NewStore extends StoreChanges {
  name: string;
  address: string;
  saleNumberPrefix?: string | undefined;
}

/** Only the fields a person may edit, as they are stored. */
const editable = ({ name, address, description, city, department, phone, isActive }: StoreChanges) => ({
  ...(name === undefined ? {} : { name }),
  ...(address === undefined ? {} : { address }),
  ...(description === undefined ? {} : { description: blankToNull(description) }),
  ...(city === undefined ? {} : { city: blankToNull(city) }),
  ...(department === undefined ? {} : { department: blankToNull(department) }),
  ...(phone === undefined ? {} : { phone: blankToNull(phone) }),
  ...(isActive === undefined ? {} : { isActive }),
});

async function assertNameIsFree(db: Pick<PrismaClient, 'store'>, actor: Actor, name: string, exceptId?: string) {
  const taken = await db.store.findFirst({
    where: {
      organizationId: actor.organizationId,
      name,
      isDeleted: false,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (taken) throw duplicateName();
}

/** Creates the store and its "Caja principal", both or neither. */
export async function createStore(db: Pick<PrismaClient, 'store' | '$transaction'>, actor: Actor, input: NewStore) {
  assertOwner(actor);
  await assertNameIsFree(db, actor, input.name);
  const { organizationId } = actor;
  try {
    return await db.$transaction(async (tx) => {
      const store = await tx.store.create({
        data: {
          ...editable(input),
          name: input.name,
          address: input.address,
          saleNumberPrefix: input.saleNumberPrefix ?? '',
          lastSaleNumber: 0,
          organizationId,
        },
      });
      await tx.cashRegister.create({
        data: { organizationId, storeId: store.id, name: DEFAULT_CASH_REGISTER_NAME },
      });
      return store;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

/** Edits, deactivates or reactivates a store. */
export async function updateStore(db: Pick<PrismaClient, 'store'>, actor: Actor, id: string, changes: StoreChanges) {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.store.findFirst({ where, select: { id: true, name: true } });
  if (!existing) throw notFound();
  if (changes.name && changes.name !== existing.name) await assertNameIsFree(db, actor, changes.name, id);
  try {
    return await db.store.update({ where, data: { ...editable(changes), updatedAt: new Date() } });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

/** Deletes (soft) a store that never sold. Only the web offers it; the API deactivates. */
export async function deleteStore(db: Pick<PrismaClient, 'store' | 'sale'>, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.store.findFirst({ where, select: { id: true } });
  if (!existing) throw notFound();
  const sales = await db.sale.count({ where: { storeId: id, organizationId: actor.organizationId } });
  if (sales > 0) {
    throw new RuleError('CONFLICT', `No se puede eliminar la tienda. Tiene ${sales} venta(s) asociada(s)`);
  }
  await db.store.update({
    where,
    data: { isDeleted: true, deletedAt: new Date(), isActive: false, updatedAt: new Date() },
  });
}

/**
 * The stores as the web reads them, newest first: an ADMIN only the active
 * ones; the OWNER picks the status and may ask for the deleted ones too.
 */
export function findStores(
  db: Pick<PrismaClient, 'store'>,
  actor: Actor,
  { isActive, includeDeleted = false }: { isActive?: boolean | undefined; includeDeleted?: boolean } = {},
) {
  const owner = actor.role === 'OWNER';
  const where: Prisma.StoreWhereInput = {
    organizationId: actor.organizationId,
    isDeleted: owner && includeDeleted ? undefined : false,
  };
  if (!owner) where.isActive = true;
  else if (typeof isActive === 'boolean') where.isActive = isActive;
  return db.store.findMany({ where, orderBy: { createdAt: 'desc' } });
}

/** One store; an ADMIN only an active one. */
export async function getStore(db: Pick<PrismaClient, 'store'>, actor: Actor, id: string) {
  const store = await db.store.findFirst({
    where: {
      id,
      organizationId: actor.organizationId,
      isDeleted: false,
      ...(actor.role === 'OWNER' ? {} : { isActive: true }),
    },
  });
  if (!store) throw notFound();
  return store;
}
