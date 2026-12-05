import { Prisma } from '@/generated/prisma';

/**
 * Conflicto de escritura en PostgreSQL: deadlock o conflicto de serialización
 * (P2034) o fallo de la API de transacción, como un timeout (P2028). Prisma los
 * lanza como errores conocidos; el llamador los convierte en 409, nunca en 500.
 */
export const isTransactionConflict = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  (error.code === 'P2034' || error.code === 'P2028');

export const transactionConflictResponse = () =>
  ({
    status: 409,
    message: 'La operación chocó con otra operación simultánea. Inténtalo de nuevo',
    data: null,
  }) as const;

/** Opciones de transacción alineadas con la venta atómica (sale-transaction.ts). */
export const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 } as const;
