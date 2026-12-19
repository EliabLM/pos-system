import { z } from 'zod';
import { NO_STORE } from '@pos/core/expenses';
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

export const updateExpenseSchema = z
  .object({
    expenseDate: businessDay,
    categoryId: idSchema,
    amount: recordExpenseSchema.shape.amount,
    paymentMethodId: idSchema,
    storeId: idSchema.nullable(),
    notes: recordExpenseSchema.shape.notes,
  })
  .partial()
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), 'Envía lo que quieres cambiar');

export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;

export type RecordExpenseInput = z.input<typeof recordExpenseSchema>;

export const expenseFiltersSchema = z
  .object({
    from: businessDay.optional(),
    to: businessDay.optional(),
    categoryId: idSchema.optional(),
    storeId: z.union([z.literal(NO_STORE), idSchema]).optional(),
    cursor: z.string().min(1).max(500).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .optional();

export type ExpenseFiltersInput = z.input<typeof expenseFiltersSchema>;

export const expenseCategoryStatusSchema = z.enum(['active', 'inactive', 'all']).optional();

const categoryName = z.string().trim().min(1, 'Escribe el nombre de la categoría').max(100, 'El nombre no puede superar 100 caracteres');

export const expenseCategoryNameSchema = categoryName;

export const expenseCategoryChangesSchema = z
  .object({ name: categoryName.optional(), isActive: z.boolean().optional() })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), 'Envía lo que quieres cambiar');

export type ExpenseCategoryChangesInput = z.input<typeof expenseCategoryChangesSchema>;
