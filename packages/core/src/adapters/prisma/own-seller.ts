import type { Prisma, Seller } from '../../generated/prisma/client.js';

/**
 * Own seller (#75): every OWNER/ADMIN has a seller linked to its account,
 * created with the membership and named after the user. It is not a server
 * action: the organization and invitation flows create it inside their own
 * transaction, the user module keeps its name in sync, and sign-in repairs a
 * member left without one by a failed invitation hook.
 */
type SellerWriter = Pick<Prisma.TransactionClient, 'seller'>;
type OwnSellerDb = Pick<Prisma.TransactionClient, 'seller' | 'user' | 'membership'>;

export const createOwnSeller = (
  db: SellerWriter,
  input: { organizationId: string; userId: string; name: string }
): Promise<Seller> =>
  db.seller.create({
    data: {
      organizationId: input.organizationId,
      userId: input.userId,
      name: input.name,
    },
  });

/** The linked seller follows the user's name; deleted sellers are left alone. */
export const syncOwnSellerName = (
  db: SellerWriter,
  input: { organizationId: string; userId: string; name: string }
): Promise<Prisma.BatchPayload> =>
  db.seller.updateMany({
    where: { organizationId: input.organizationId, userId: input.userId, isDeleted: false },
    data: { name: input.name },
  });

/**
 * Repairs the invariant "every usable membership has its own seller". The
 * invitation hook runs after Better Auth already created the membership, so a
 * failure there can leave an ACTIVE member without a seller; the next sign-in
 * fills the gap. Idempotent: existing linked sellers are skipped.
 */
export const ensureOwnSellers = async (db: OwnSellerDb, userId: string): Promise<void> => {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true },
  });
  if (!user) return;

  const memberships = await db.membership.findMany({
    where: {
      userId,
      status: 'ACTIVE',
      deletedAt: null,
      organization: { isActive: true, isDeleted: false },
    },
    select: { organizationId: true },
  });
  if (memberships.length === 0) return;

  await db.seller.createMany({
    data: memberships.map((membership) => ({
      organizationId: membership.organizationId,
      userId,
      name: user.name,
    })),
    skipDuplicates: true,
  });
};
