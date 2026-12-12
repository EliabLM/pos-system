import { Prisma } from '@pos/core/prisma/client';
import { Serialized } from '@/interfaces';
import { prisma } from '@pos/core/db';

export { prisma };

export const serializeDecimals = <T>(value: T): Serialized<T> => {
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
