/**
 * Authorization error of the actor (see `actor.ts`). Kept in its own module,
 * without server dependencies, so shared rules (`common.schemas.ts`) can throw
 * it too.
 */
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
