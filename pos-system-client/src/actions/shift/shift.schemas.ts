import { z } from 'zod';
import { idSchema, longText, money } from '../common.schemas';

/** Open a turno in a free caja of the actor's store (OWNER: any store). */
export const openShiftInputSchema = z.object({
  cashRegisterId: idSchema,
  base: money,
});

/** First close step: count the cash without seeing the expected amount. */
export const countShiftInputSchema = z.object({
  countedCash: money,
});

/** Second close step: the note is mandatory when the arqueo does not match. */
export const closeShiftInputSchema = z.object({
  countedCash: money,
  note: longText.nullish(),
});

export type OpenShiftInput = z.input<typeof openShiftInputSchema>;
export type CountShiftInput = z.input<typeof countShiftInputSchema>;
export type CloseShiftInput = z.input<typeof closeShiftInputSchema>;
