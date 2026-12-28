import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { saleNumberPrefixFrom } from '../../domain/sale-number-prefix.js';
import { auditCreated, auditDeleted, auditUpdated, lockForChange, rowValues } from './bitacora.js';
import { isUniqueViolation } from './unique-violation.js';

export const DEFAULT_CASH_REGISTER_NAME = 'Caja principal';

export const STORE_NOT_FOUND_MESSAGE = 'Tienda no encontrada';
export const DUPLICATE_STORE_NAME_MESSAGE = 'Ya existe una tienda con ese nombre en la organización';

export const STORE_NOT_AVAILABLE_MESSAGE = 'La tienda no existe, está inactiva o no es de tu organización';

export const findAssignableStore = (db: Pick<PrismaClient, 'store'>, storeId: string, organizationId: string) =>
  db.store.findFirst({
    where: { id: storeId, organizationId, isActive: true, isDeleted: false },
    select: { id: true, name: true },
  });

const notFound = () => new RuleError('NOT_FOUND', STORE_NOT_FOUND_MESSAGE);

const STORE_COUNTER = ['lastSaleNumber'] as const;
const storeTarget = (id: string) => ({ targetType: 'store', targetId: id, storeId: id });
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
          saleNumberPrefix: blankToNull(input.saleNumberPrefix) ?? saleNumberPrefixFrom(input.name),
          lastSaleNumber: 0,
          organizationId,
        },
      });
      const register = await tx.cashRegister.create({
        data: { organizationId, storeId: store.id, name: DEFAULT_CASH_REGISTER_NAME },
      });
      await auditCreated(tx, actor, 'store.created', storeTarget(store.id), rowValues(store, STORE_COUNTER));
      await auditCreated(
        tx,
        actor,
        'cash_register.created',
        { targetType: 'cash_register', targetId: register.id, storeId: store.id },
        rowValues(register),
      );
      return store;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

export async function updateStore(
  db: Pick<PrismaClient, 'store' | '$transaction'>,
  actor: Actor,
  id: string,
  changes: StoreChanges,
) {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.store.findFirst({ where, select: { id: true, name: true } });
  if (!existing) throw notFound();
  if (changes.name && changes.name !== existing.name) await assertNameIsFree(db, actor, changes.name, id);
  try {
    return await db.$transaction(async (tx) => {
      if (!(await lockForChange(tx, 'store', actor.organizationId, id))) throw notFound();
      const before = await tx.store.findFirst({ where });
      if (!before) throw notFound();
      const store = await tx.store.update({ where, data: { ...editable(changes), updatedAt: new Date() } });
      await auditUpdated(
        tx,
        actor,
        'store.updated',
        storeTarget(id),
        rowValues(before, STORE_COUNTER),
        rowValues(store, STORE_COUNTER),
      );
      return store;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

export async function deleteStore(
  db: Pick<PrismaClient, 'store' | 'sale' | '$transaction'>,
  actor: Actor,
  id: string,
): Promise<void> {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.store.findFirst({ where, select: { id: true } });
  if (!existing) throw notFound();
  const sales = await db.sale.count({ where: { storeId: id, organizationId: actor.organizationId } });
  if (sales > 0) {
    throw new RuleError('CONFLICT', `No se puede eliminar la tienda. Tiene ${sales} venta(s) asociada(s)`);
  }
  await db.$transaction(async (tx) => {
    if (!(await lockForChange(tx, 'store', actor.organizationId, id))) throw notFound();
    const before = await tx.store.findFirst({ where });
    if (!before) throw notFound();
    const openingBalances = await tx.customerOpeningBalance.count({
      where: { storeId: id, organizationId: actor.organizationId, isDeleted: false },
    });
    if (openingBalances > 0) {
      throw new RuleError(
        'CONFLICT',
        `No se puede eliminar la tienda. Tiene ${openingBalances} saldo(s) inicial(es) de clientes. Desactívala en su lugar.`,
      );
    }
    await tx.store.update({
      where,
      data: { isDeleted: true, deletedAt: new Date(), isActive: false, updatedAt: new Date() },
    });
    await auditDeleted(tx, actor, 'store.deleted', storeTarget(id), rowValues(before, STORE_COUNTER));
  });
}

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
  if (!owner) {
    if (!actor.storeId) return Promise.resolve([]);
    where.id = actor.storeId;
    where.isActive = true;
  } else if (typeof isActive === 'boolean') where.isActive = isActive;
  return db.store.findMany({ where, orderBy: { createdAt: 'desc' } });
}

export async function getStore(db: Pick<PrismaClient, 'store'>, actor: Actor, id: string) {
  if (actor.role !== 'OWNER' && actor.storeId !== id) throw notFound();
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
