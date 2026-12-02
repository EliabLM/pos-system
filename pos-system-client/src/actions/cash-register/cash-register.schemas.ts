import { z } from 'zod';
import { idSchema, name } from '../common.schemas';

/** Whitelisted fields to create a caja: the store comes from the owner choice. */
export const createCashRegisterInputSchema = z.object({
  storeId: idSchema,
  name,
});

/** Rename and/or (de)activate a caja. */
export const updateCashRegisterInputSchema = z
  .object({
    name: name.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((input) => input.name !== undefined || input.isActive !== undefined, {
    message: 'Indica el nombre o el estado de la caja',
  });

export type CreateCashRegisterInput = z.input<typeof createCashRegisterInputSchema>;
export type UpdateCashRegisterInput = z.input<typeof updateCashRegisterInputSchema>;
