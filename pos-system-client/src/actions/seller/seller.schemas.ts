import { z } from 'zod';
import { name, shortText } from '../common.schemas';

/** Campos editables del vendedor; organización y auditoría los pone el servidor. */
export const createSellerInputSchema = z.object({
  name,
});

export const updateSellerInputSchema = z
  .object({
    name: name.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.isActive !== undefined, {
    message: 'Indica el nombre o el estado del vendedor',
  });

export const sellerFiltersSchema = z
  .object({
    search: shortText.optional(),
    isActive: z.boolean().optional(),
  })
  .optional();

export type CreateSellerInput = z.input<typeof createSellerInputSchema>;
export type UpdateSellerInput = z.input<typeof updateSellerInputSchema>;
export type SellerFiltersInput = z.input<typeof sellerFiltersSchema>;
