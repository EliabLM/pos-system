import { Prisma } from '@pos/core/prisma/client';
import { Serialized } from '@/interfaces';
import { prisma } from '@pos/core/db';

// Instancia única de Prisma Client (singleton en globalThis, ver @pos/core/db)
export { prisma };

/**
 * Convierte recursivamente los `Prisma.Decimal` (dinero: numeric(12,2) en la DB)
 * a `number` en la frontera de las server actions. Los `Decimal` no sobreviven
 * la serialización server→client de Next.js, y toda la UI opera con `number`.
 */
export const serializeDecimals = <T>(value: T): Serialized<T> => {
  // isDecimal, not instanceof: the value may come from another copy of the
  // Prisma runtime (another bundle layer) and still be a Decimal.
  if (Prisma.Decimal.isDecimal(value)) {
    return value.toNumber() as unknown as Serialized<T>;
  }
  if (value === null || value instanceof Date || typeof value !== 'object') {
    return value as unknown as Serialized<T>;
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeDecimals(item)) as unknown as Serialized<T>;
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = serializeDecimals(entry);
  }
  return result as unknown as Serialized<T>;
};
