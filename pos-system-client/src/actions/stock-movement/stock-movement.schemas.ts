import { z } from 'zod';
import { idSchema, shortText } from '../common.schemas';
import { SEARCH_MAX_LENGTH } from '../../lib/search-limit';

const movementType = z.enum(['IN', 'OUT', 'ADJUSTMENT']);
const optionalText = shortText.nullish().transform((value) => value || null);

export const createStockMovementInputSchema = z
  .object({
    productId: idSchema,
    type: movementType,
    quantity: z.number().int().nonnegative('La cantidad no puede ser negativa').max(1_000_000_000),
    reason: optionalText,
    reference: optionalText,
    storeId: idSchema.nullish().transform((value) => value ?? null),
  })
  .superRefine((movement, context) => {
    if (movement.type !== 'ADJUSTMENT' && movement.quantity === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'La cantidad debe ser mayor a 0',
      });
    }
  });

export const stockMovementFiltersSchema = z
  .object({
    productId: idSchema.optional(),
    type: movementType.optional(),
    userId: idSchema.optional(),
    storeId: idSchema.optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    search: z.string().trim().max(SEARCH_MAX_LENGTH).optional(),
  })
  .optional();

export type CreateStockMovementInput = z.input<typeof createStockMovementInputSchema>;
export type StockMovementFiltersInput = z.input<typeof stockMovementFiltersSchema>;
