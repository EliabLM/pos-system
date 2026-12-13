import { z } from 'zod';
import { validatePassword } from '@pos/core/validation';
import { SEARCH_MAX_LENGTH } from '../../lib/search-limit';

const id = z.string().regex(/^[0-9a-f-]{36}$/i, 'ID inválido');
const role = z.enum(['OWNER', 'ADMIN']);
const password = z
  .string()
  .max(128)
  .superRefine((value, ctx) => {
    const result = validatePassword(value);
    if (!result.valid) {
      ctx.addIssue({ code: 'custom', message: result.errors[0] ?? 'Contraseña inválida' });
    }
  });

const optionalStoreId = z.preprocess((value) => (value === '' ? null : value), id.nullish());

export const idSchema = id;

export const updateUserInputSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  email: z.string().trim().toLowerCase().email('Email inválido').max(254).optional(),
  image: z.string().trim().max(2048).nullish(),
  isActive: z.boolean().optional(),
  password: password.optional(),
  role: role.optional(),
  storeId: optionalStoreId,
});

export const userFiltersSchema = z
  .object({
    isActive: z.boolean().optional(),
    role: role.optional(),
    storeId: id.optional(),
    search: z.string().trim().max(SEARCH_MAX_LENGTH).optional(),
  })
  .optional();
