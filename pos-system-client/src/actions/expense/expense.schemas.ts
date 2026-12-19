import { z } from 'zod';
import { idSchema } from '../common.schemas';

const businessDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa una fecha AAAA-MM-DD');

export const recordExpenseSchema = z.object({
  expenseDate: businessDay.optional(),
  categoryId: idSchema,
  amount: z
    .number('Escribe el monto')
    .finite('Escribe el monto')
    .positive('El monto debe ser mayor a 0')
    .max(9_999_999_999.99, 'El monto es demasiado grande'),
  paymentMethodId: idSchema,
  storeId: idSchema.nullish(),
  notes: z.string().trim().max(500, 'La nota no puede superar 500 caracteres').nullish(),
});

export type RecordExpenseInput = z.input<typeof recordExpenseSchema>;

export const expenseFiltersSchema = z
  .object({
    from: businessDay.optional(),
    to: businessDay.optional(),
    categoryId: idSchema.optional(),
    storeId: idSchema.optional(),
    cursor: z.string().min(1).max(500).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .optional();

export type ExpenseFiltersInput = z.input<typeof expenseFiltersSchema>;

export const expenseCategoryStatusSchema = z.enum(['active', 'inactive', 'all']).optional();
