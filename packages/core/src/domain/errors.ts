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

export const RULE_ERROR_STATUS = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  INVALID: 422,
  UNAVAILABLE: 503,
} as const satisfies Record<RuleErrorKind, number>;

export const NO_ASSIGNED_STORE_MESSAGE = 'No tienes una tienda asignada. Pide al propietario que te asigne una';
