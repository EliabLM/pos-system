import type { Prisma } from '@/generated/prisma';

/**
 * Own seller (#75): every OWNER/ADMIN has a seller linked to its account,
 * created with the membership and named after the user. It is not a server
 * action: the organization and invitation flows create it inside their own
 * transaction, and the user module keeps its name in sync.
 */
type SellerWriter = Pick<Prisma.TransactionClient, 'seller'>;

export const createOwnSeller = (
  db: SellerWriter,
  input: { organizationId: string; userId: string; name: string }
) =>
  db.seller.create({
    data: {
      organizationId: input.organizationId,
      userId: input.userId,
      name: input.name,
    },
  });

/** The linked seller follows the user's name. */
export const syncOwnSellerName = (
  db: SellerWriter,
  input: { organizationId: string; userId: string; name: string }
) =>
  db.seller.updateMany({
    where: { organizationId: input.organizationId, userId: input.userId },
    data: { name: input.name },
  });
