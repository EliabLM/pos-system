import type { PrismaClient } from '@/generated/prisma/client';

/** Message shared by the flows that assign a store to a member (#93). */
export const STORE_NOT_AVAILABLE_MESSAGE =
  'La tienda no existe, está inactiva o no es de tu organización';

type StoreReader = Pick<PrismaClient, 'store'>;

/**
 * Store the OWNER may assign to a member: same organization, active and not
 * deleted. Invitations (#89) and user updates (#93) share this rule.
 */
export const findAssignableStore = (db: StoreReader, storeId: string, organizationId: string) =>
  db.store.findFirst({
    where: { id: storeId, organizationId, isActive: true, isDeleted: false },
    select: { id: true, name: true },
  });
