import { z } from 'zod';
import { businessDateInput, idSchema, topLimitSchema } from '../common.schemas';

export const dashboardStoreSchema = idSchema.nullish();

export const salesByPeriodInputSchema = z.object({
  period: z.enum(['day', 'week', 'month', 'year']),
  storeId: dashboardStoreSchema,
  referenceDate: businessDateInput.optional(),
});

export const topProductsInputSchema = z.object({
  period: z.enum(['today', 'week', 'month', 'year']),
  storeId: dashboardStoreSchema,
  limit: topLimitSchema.default(10),
});

export const cashStatusInputSchema = z.object({
  storeId: dashboardStoreSchema,
  date: businessDateInput.optional(),
});
