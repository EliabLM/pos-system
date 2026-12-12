import { RuleError, type RuleErrorKind } from '@pos/core/errors';
import { Prisma } from '@pos/core/prisma/client';

export const isTransactionConflict = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2034' || error.code === 'P2028');

export const transactionConflictResponse = () =>
  ({
    status: 409,
    message: 'La operación chocó con otra operación simultánea. Inténtalo de nuevo',
    data: null,
  }) as const;

export const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 } as const;

const RULE_STATUS: Record<RuleErrorKind, 400 | 403 | 404 | 409 | 503> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  INVALID: 400,
  UNAVAILABLE: 503,
};

export const ruleErrorResponse = (error: RuleError) =>
  ({ status: RULE_STATUS[error.kind], message: error.message, data: null }) as const;

export const ruleResponse = (error: unknown) => (error instanceof RuleError ? ruleErrorResponse(error) : null);
