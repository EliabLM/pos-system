import { systemDb } from '@pos/core/db';
import { isInvitationId } from './invitation-link';

export interface InvitationLinkView {
  id: string;
  email: string;
  organizationName: string;
  storeName: string | null;
}

export async function getInvitationLinkView(id: string): Promise<InvitationLinkView | null> {
  if (!isInvitationId(id)) return null;
  const invitation = await systemDb.invitation.findFirst({
    where: {
      id,
      status: 'pending',
      expiresAt: { gt: new Date() },
      organization: { isActive: true, isDeleted: false },
    },
    select: {
      id: true,
      email: true,
      organization: { select: { name: true } },
      store: { select: { name: true, isActive: true, isDeleted: true } },
    },
  });
  if (!invitation) return null;
  const store = invitation.store;
  return {
    id: invitation.id,
    email: invitation.email,
    organizationName: invitation.organization.name,
    storeName: store && store.isActive && !store.isDeleted ? store.name : null,
  };
}
