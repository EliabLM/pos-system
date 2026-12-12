import { z } from 'zod';

export const pageInput = ({ defaultSize, maxSize }: { defaultSize: number; maxSize: number }) => ({
  limit: z
    .number()
    .int()
    .min(1)
    .max(maxSize)
    .default(defaultSize)
    .describe(`Cuántos traer (máximo ${maxSize})`),
  cursor: z.string().max(500).optional().describe('El cursor de la respuesta anterior (su `nextCursor`), para traer los siguientes'),
});

export const nextCursor = z.string().nullable().describe('Para pedir los siguientes; `null` si no hay más');

export const moreResults = (cursor: string | null): string[] =>
  cursor ? ['Hay más: repite la herramienta con los mismos datos y este cursor.', `Cursor: ${cursor}`] : [];
