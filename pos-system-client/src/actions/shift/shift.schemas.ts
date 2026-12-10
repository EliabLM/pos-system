import { z } from 'zod';
import { businessDateInput, idSchema, longText, money } from '../common.schemas';

/** Open a turno in a free caja of the actor's store (OWNER: any store). */
export const openShiftInputSchema = z.object({
  cashRegisterId: idSchema,
  base: money,
});

/** First close step: count the cash without seeing the expected amount. The count is final. */
export const countShiftInputSchema = z.object({
  countedCash: money,
});

/**
 * Second close step: only the note, mandatory when the arqueo does not match.
 * Strict, so another counted amount is refused instead of ignored.
 */
export const closeShiftInputSchema = z.strictObject(
  { note: longText.nullish() },
  { error: 'Para cerrar solo se envía la nota: el conteo ya quedó registrado' }
);

/** A retiro (WITHDRAWAL) or ingreso (DEPOSIT) needs an amount and a reason. */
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

/** Shifts of a business day, optionally of one caja (CC-POS-44). */
export const shiftsFilterSchema = z.object({
  date: businessDateInput.optional(),
  cashRegisterId: idSchema.optional(),
  /** Opaque: the `nextCursor` of the previous page. */
  cursor: z.string().max(200).optional(),
});

export type OpenShiftInput = z.input<typeof openShiftInputSchema>;
export type CountShiftInput = z.input<typeof countShiftInputSchema>;
export type CloseShiftInput = z.input<typeof closeShiftInputSchema>;
export type RecordShiftMovementInput = z.input<typeof recordShiftMovementInputSchema>;
export type ShiftsFilterInput = z.input<typeof shiftsFilterSchema>;
