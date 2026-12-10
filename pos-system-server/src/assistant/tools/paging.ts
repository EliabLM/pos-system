import { z } from 'zod';

/**
 * The lists of the assistant come in small pages (#333): what a person can read
 * in a conversation. `cursor` is the `nextCursor` of the previous answer.
 */
export const pageInput = ({ defaultSize, maxSize }: { defaultSize: number; maxSize: number }) => ({
  limit: z
    .number()
    .int()
    .min(1)
    .max(maxSize)
    .default(defaultSize)
    .describe(`Cuántos traer (máximo ${maxSize})`),
  cursor: z.string().max(500).optional().describe('El `nextCursor` de la respuesta anterior, para traer los siguientes'),
});

export const nextCursor = z.string().nullable().describe('Para pedir los siguientes; `null` si no hay más');

/** The line that tells the assistant the list goes on. */
export const MORE_RESULTS = 'Hay más: repite la herramienta con el cursor para verlos.';
