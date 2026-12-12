import type { Request } from 'express';
import { z } from 'zod';
import { ValidationError } from '../../domain/errors.js';

export function idempotencyKeyOf(req: Request): string {
  const value = req.get('idempotency-key');
  const parsed = z.uuid().safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ValidationError([
    {
      field: 'Idempotency-Key',
      message: value ? 'Debe ser un UUID' : 'Es obligatoria en las operaciones que escriben: envía un UUID por intento',
    },
  ]);
}
