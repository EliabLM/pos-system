import type { MembershipRole } from '../generated/prisma/enums.js';

/**
 * Who is acting. Without server dependencies, so shared rules of the web
 * (`common.schemas.ts`) can use it too.
 */
export type ActorRole = MembershipRole;

export interface Actor {
  userId: string;
  organizationId: string;
  role: ActorRole;
  /** Default store of the membership (null = not bound to a store). */
  storeId: string | null;
}

/** Why a signed-in user with a membership has no actor (shown on the login page). */
export type BlockedMembershipReason = 'organizacion-desactivada' | 'membresia-suspendida';

export type ActorErrorCode = 'UNAUTHENTICATED' | 'FORBIDDEN';

export class ActorError extends Error {
  readonly code: ActorErrorCode;
  readonly status: 401 | 403;

  constructor(code: ActorErrorCode, message?: string) {
    super(message ?? (code === 'UNAUTHENTICATED' ? 'No autenticado' : 'Acción no autorizada'));
    this.name = 'ActorError';
    this.code = code;
    this.status = code === 'UNAUTHENTICATED' ? 401 : 403;
  }
}
