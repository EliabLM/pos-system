import { systemDb } from '@pos/core/db';
import { isInvitationId } from './invitation-link';

export interface InvitationLinkView {
  id: string;
  email: string;
  organizationName: string;
  /** Store the member will operate (#89); null for older invitations or when the store is no longer assignable (#93). */
  storeName: string | null;
}

/**
 * What the /invitacion/<id> page may show (#20): a pending, unexpired
 * invitation of an active organization; null otherwise (revoked, accepted,
 * expired or unknown look the same). Accepting goes through Better Auth,
 * which checks all of this again.
 */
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
    // Accepting does not assign a store deactivated or deleted in the meantime
    // (#93); the link must not announce it either.
    storeName: store && store.isActive && !store.isDeleted ? store.name : null,
  };
}
