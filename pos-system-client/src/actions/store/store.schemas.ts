import { z } from 'zod';
import { name, optionalText, shortText } from '../common.schemas';

const editableFields = {
  name,
  address: shortText.min(1, 'La dirección es requerida'),
  description: optionalText,
  city: optionalText,
  department: optionalText,
  phone: optionalText,
  isActive: z.boolean(),
};

export const createStoreInputSchema = z.object({
  ...editableFields,
  saleNumberPrefix: shortText.default(''),
  isActive: z.boolean().default(true),
});

export const updateStoreInputSchema = z.object(editableFields).partial();

export type CreateStoreInput = z.input<typeof createStoreInputSchema>;
export type UpdateStoreInput = z.input<typeof updateStoreInputSchema>;
