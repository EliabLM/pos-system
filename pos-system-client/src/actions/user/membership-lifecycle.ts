import { revokeAssistantConnections } from '@pos/core/assistant-connections';
import type { Prisma } from '@pos/core/prisma/client';

/**
 * Baja de una membresía (#90). La baja lógica del usuario y de su membresía
 * desactiva el vendedor ligado a esa cuenta en esa organización. El vendedor
 * nunca se borra: sus ventas y su nombre se conservan.
 *
 * La baja también revoca las conexiones de asistente de la persona en esa
 * organización (#336).
 *
 * Recibe el cliente de transacción para que los cambios sean atómicos.
 */
type MembershipLifecycleDb = Pick<
  Prisma.TransactionClient,
  'user' | 'membership' | 'seller' | 'oauthConsent' | 'oauthRefreshToken' | 'oauthAccessToken'
>;

export const softDeleteMember = async (
  db: MembershipLifecycleDb,
  input: { userId: string; organizationId: string; now?: Date }
): Promise<void> => {
  const now = input.now ?? new Date();

  await db.user.update({
    where: { id: input.userId },
    data: { isDeleted: true, deletedAt: now, isActive: false, updatedAt: now },
  });

  await db.membership.updateMany({
    where: {
      userId: input.userId,
      organizationId: input.organizationId,
      deletedAt: null,
    },
    data: { deletedAt: now },
  });

  // #90: el vendedor de la cuenta deja de ofrecerse, pero no se borra.
  await db.seller.updateMany({
    where: {
      organizationId: input.organizationId,
      userId: input.userId,
      isDeleted: false,
    },
    data: { isActive: false },
  });

  await revokeAssistantConnections(db, input);
};
