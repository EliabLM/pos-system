import type { Actor, ActorRole } from '../../domain/actor.js';
import { prisma } from './db.js';

export interface ActorProfile {
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string };
  role: ActorRole;
  /** Store the member is bound to; null when it has none. */
  store: { id: string; name: string } | null;
}

/**
 * Who the actor is, by name. Call it after `requireActor()`, in the same async
 * chain: the organization and the store are read under its tenant (#26).
 */
export async function getActorProfile(actor: Actor): Promise<ActorProfile> {
  const [user, organization, store] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { id: true, name: true, email: true } }),
    prisma.organization.findUniqueOrThrow({ where: { id: actor.organizationId }, select: { id: true, name: true } }),
    actor.storeId
      ? prisma.store.findFirst({
          where: { id: actor.storeId, organizationId: actor.organizationId, isDeleted: false },
          select: { id: true, name: true },
        })
      : null,
  ]);
  return { user, organization, role: actor.role, store };
}
