import { z } from 'zod';
import { businessDateInput, idSchema, longText, money } from '../common.schemas';

export const openShiftInputSchema = z.object({
  cashRegisterId: idSchema,
  base: money,
});

export const countShiftInputSchema = z.object({
  countedCash: money,
});

export const closeShiftInputSchema = z.strictObject(
  { note: longText.nullish() },
  { error: 'Para cerrar solo se envía la nota: el conteo ya quedó registrado' }
);

export const recordShiftMovementInputSchema = z.object({
  type: z.enum(['WITHDRAWAL', 'DEPOSIT']),
  amount: z
    .number()
    .finite()
    .positive('El monto debe ser mayor que cero')
    .max(9_999_999_999.99),
  reason: z
    .string()
    .trim()
    .min(1, 'El motivo es obligatorio')
    .max(500, 'El motivo no puede superar 500 caracteres'),
});

export const shiftsFilterSchema = z.object({
  date: businessDateInput.optional(),
  cashRegisterId: idSchema.optional(),
  cursor: z.string().max(200).optional(),
});

export type OpenShiftInput = z.input<typeof openShiftInputSchema>;
export type CountShiftInput = z.input<typeof countShiftInputSchema>;
export type CloseShiftInput = z.input<typeof closeShiftInputSchema>;
export type RecordShiftMovementInput = z.input<typeof recordShiftMovementInputSchema>;
export type ShiftsFilterInput = z.input<typeof shiftsFilterSchema>;
