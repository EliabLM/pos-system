import type { Prisma, PrismaClient, Store } from '@/generated/prisma/client';

/** Name of the cash register every new store starts with (the owner can rename it). */
export const DEFAULT_CASH_REGISTER_NAME = 'Caja principal';

/**
 * Creates a store and its "Caja principal" in one transaction: the owner can
 * start selling without configuring anything, and a store never exists without
 * a cash register (or the other way around).
 *
 * Receives the Prisma client so it can run against PostgreSQL in `test:db`.
 */
export const createStoreWithDefaultCashRegister = async (
  db: PrismaClient,
  data: Prisma.StoreUncheckedCreateInput
): Promise<Store> =>
  db.$transaction(async (tx) => {
    const store = await tx.store.create({ data });
    await tx.cashRegister.create({
      data: { organizationId: data.organizationId, storeId: store.id, name: DEFAULT_CASH_REGISTER_NAME },
    });
    return store;
  });
