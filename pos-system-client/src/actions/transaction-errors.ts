import { Prisma } from '@/generated/prisma';

/**
 * Conflicto de escritura en PostgreSQL: deadlock o conflicto de serialización
 * (P2034) o fallo de la API de transacción, como un timeout (P2028). El
 * llamador los convierte en 409, nunca en 500.
 *
 * Prisma no siempre traduce el deadlock a P2034: desde una consulta del modelo
 * puede llegar como error desconocido con el código 40P01 de PostgreSQL.
 */
export const isTransactionConflict = (error: unknown): boolean => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === 'P2034' || error.code === 'P2028';
  }
  return error instanceof Error && error.message.includes('code: "40P01"');
};

export const transactionConflictResponse = () =>
  ({
    status: 409,
    message: 'La operación chocó con otra operación simultánea. Inténtalo de nuevo',
    data: null,
  }) as const;

/** Opciones de transacción alineadas con la venta atómica (sale-transaction.ts). */
export const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 } as const;
