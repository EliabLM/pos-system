import type { Prisma, PrismaClient, Seller } from '../../generated/prisma/client.js';
import type { ActorChannel } from '../../domain/actor.js';
import { auditCreated, rowValues } from './bitacora.js';

export const SELLER_PERSONAL_FIELDS = ['name'] as const;

type SellerWriter = Pick<Prisma.TransactionClient, 'seller'>;
type OwnSellerDb = Pick<PrismaClient, 'user' | 'membership' | '$transaction'>;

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

export const syncOwnSellerName = (
  db: SellerWriter,
  input: { organizationId: string; userId: string; name: string }
): Promise<Prisma.BatchPayload> =>
  db.seller.updateMany({
    where: { organizationId: input.organizationId, userId: input.userId, isDeleted: false },
    data: { name: input.name },
  });

export const ensureOwnSellers = async (
  db: OwnSellerDb,
  userId: string,
  channel?: ActorChannel,
): Promise<void> => {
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

  await db.$transaction(async (tx) => {
    const created = await tx.seller.createManyAndReturn({
      data: memberships.map((membership) => ({
        organizationId: membership.organizationId,
        userId,
        name: user.name,
      })),
      skipDuplicates: true,
    });
    for (const seller of created) {
      await auditCreated(
        tx,
        { userId, organizationId: seller.organizationId, channel },
        'seller.created',
        { targetType: 'seller', targetId: seller.id },
        rowValues(seller),
        { personal: SELLER_PERSONAL_FIELDS },
      );
    }
  });
};
