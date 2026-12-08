import { z } from 'zod';
import { ValidationError } from '../../domain/errors.js';

const spanish = z.locales.es().localeError;

/** The input parsed by its schema, or a 422 that names every invalid field. */
export function validate<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
  const result = schema.safeParse(input, { error: spanish });
  if (result.success) return result.data;
  throw new ValidationError(
    result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
  );
}
