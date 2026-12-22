import { headers } from 'next/headers';
import { createActorResolver } from '@pos/core/actor';
import { ActorError, type Actor, type ActorRole, type BlockedMembershipReason } from '@pos/core/actor-error';
import { apiSession } from './api-session';

export { ActorError, type ActorErrorCode } from '@pos/core/actor-error';
export type { Actor, ActorRole, BlockedMembershipReason };

const actors = createActorResolver(apiSession);

export const requireSessionUserId = (): Promise<string> => actors.requireSessionUserId(headers());

export const requireOnboardingUser = (): Promise<{ userId: string }> => actors.requireOnboardingUser(headers());

export const blockedMembershipReason = (): Promise<BlockedMembershipReason> =>
  actors.blockedMembershipReason(headers());

export const getActor = (): Promise<Actor> => actors.getActor(headers());

export const requireActor = (options: { roles?: readonly ActorRole[] } = {}): Promise<Actor> =>
  actors.requireActor(headers(), options);

export function actorErrorResponse(error: unknown): { status: 401 | 403; message: string; data: null } | null {
  if (error instanceof ActorError) {
    return { status: error.status, message: error.message, data: null };
  }
  return null;
}
