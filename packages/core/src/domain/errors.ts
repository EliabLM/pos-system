/**
 * A business rule said no. The use cases of the core throw it and each entry
 * turns it into its own answer: the API into an RFC 9457 problem, the server
 * actions into an `ActionResponse`. The message is for the person, in Spanish.
 */
export type RuleErrorKind = 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' | 'INVALID' | 'UNAVAILABLE';

export class RuleError extends Error {
  constructor(
    readonly kind: RuleErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'RuleError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** HTTP status of each kind, the same in the API and the server actions. */
export const RULE_ERROR_STATUS = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  INVALID: 422,
  /** Not now: the same request may work in a moment. */
  UNAVAILABLE: 503,
} as const satisfies Record<RuleErrorKind, number>;

/** An ADMIN (administrador) works only in its assigned store: without one it neither sells nor reads sales. */
export const NO_ASSIGNED_STORE_MESSAGE = 'No tienes una tienda asignada. Pide al propietario que te asigne una';
