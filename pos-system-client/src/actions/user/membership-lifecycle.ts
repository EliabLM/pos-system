import { revokeAssistantConnections } from '@pos/core/assistant-connections';
import type { Prisma } from '@pos/core/prisma/client';

/**
 * Baja y restauración de una membresía (#90). La baja lógica del usuario y de
 * su membresía desactiva el vendedor ligado a esa cuenta en esa organización;
 * la restauración lo reactiva. El vendedor nunca se borra: sus ventas y su
 * nombre se conservan, y el único (organización, usuario) impide crear otro.
 *
 * La baja también revoca las conexiones de asistente de la persona en esa
 * organización (#336); la restauración no las devuelve.
 *
 * Reciben el cliente de transacción para que los cambios sean atómicos.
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

export const restoreMember = async (
  db: MembershipLifecycleDb,
  input: { userId: string; organizationId: string; now?: Date }
): Promise<void> => {
  const now = input.now ?? new Date();

  await db.user.update({
    where: { id: input.userId },
    data: { isDeleted: false, deletedAt: null, updatedAt: now },
  });

  await db.membership.updateMany({
    where: { userId: input.userId, organizationId: input.organizationId },
    data: { deletedAt: null },
  });

  // Mismo vendedor, mismo id: la restauración no crea otro.
  await db.seller.updateMany({
    where: {
      organizationId: input.organizationId,
      userId: input.userId,
      isDeleted: false,
    },
    data: { isActive: true },
  });
};
