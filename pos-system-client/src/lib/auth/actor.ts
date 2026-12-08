import { headers } from 'next/headers';
import { createActorResolver } from '@pos/core/actor';
import { ActorError, type Actor, type ActorRole, type BlockedMembershipReason } from '@pos/core/actor-error';
import { auth } from './better-auth';

/**
 * The web entry of the actor (resolution in @pos/core): it adds the headers of
 * the current Next request. Server actions and route handlers import from here.
 *
 * `headers()` is passed without awaiting it: the core opens the organization
 * scope before its first await, so it reaches the caller (#26).
 */

export { ActorError, type ActorErrorCode } from '@pos/core/actor-error';
export type { Actor, ActorRole, BlockedMembershipReason };

const actors = createActorResolver(auth);

/** Session user WITHOUT tenancy. Never use it to authorize tenant data. */
export const requireSessionUserId = (): Promise<string> => actors.requireSessionUserId(headers());

/** Onboarding: the authenticated user without any membership. */
export const requireOnboardingUser = (): Promise<{ userId: string }> => actors.requireOnboardingUser(headers());

/** Why a signed-in user with a membership has no actor (login page). */
export const blockedMembershipReason = (): Promise<BlockedMembershipReason> =>
  actors.blockedMembershipReason(headers());

/** The authenticated actor, or `ActorError` (401/403). */
export const getActor = (): Promise<Actor> => actors.getActor(headers());

/** `getActor()` plus a role check. Without `roles`, any member (OWNER or ADMIN) passes. */
export const requireActor = (options: { roles?: readonly ActorRole[] } = {}): Promise<Actor> =>
  actors.requireActor(headers(), options);

/**
 * Maps an `ActorError` to the standard action response. Returns null for any
 * other error so the caller keeps its own error handling.
 */
export function actorErrorResponse(error: unknown): { status: 401 | 403; message: string; data: null } | null {
  if (error instanceof ActorError) {
    return { status: error.status, message: error.message, data: null };
  }
  return null;
}
