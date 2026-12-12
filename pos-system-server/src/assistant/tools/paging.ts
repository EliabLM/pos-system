import { z } from 'zod';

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

export const MORE_RESULTS = 'Hay más: repite la herramienta con el cursor para verlos.';
