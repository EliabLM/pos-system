import { RuleError, type RuleErrorKind } from '@pos/core/errors';
import { Prisma } from '@pos/core/prisma/client';

/**
 * Conflicto de escritura en PostgreSQL: deadlock o conflicto de serialización
 * (P2034) o fallo de la API de transacción, como un timeout (P2028). El
 * llamador los convierte en 409, nunca en 500.
 */
export const isTransactionConflict = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2034' || error.code === 'P2028');

export const transactionConflictResponse = () =>
  ({
    status: 409,
    message: 'La operación chocó con otra operación simultánea. Inténtalo de nuevo',
    data: null,
  }) as const;

/** Opciones de transacción alineadas con la venta atómica (sale-transaction.ts). */
export const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 } as const;

/** Status of a rule of the core in an `ActionResponse`: invalid input is a 400 here (the API answers 422). */
const RULE_STATUS: Record<RuleErrorKind, 400 | 403 | 404 | 409 | 503> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  INVALID: 400,
  UNAVAILABLE: 503,
};

/** The `ActionResponse` of a rule of the core that said no. */
export const ruleErrorResponse = (error: RuleError) =>
  ({ status: RULE_STATUS[error.kind], message: error.message, data: null }) as const;

/** `ruleErrorResponse` for a catch block: null when the error is not a rule of the core. */
export const ruleResponse = (error: unknown) => (error instanceof RuleError ? ruleErrorResponse(error) : null);
