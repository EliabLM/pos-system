import { z } from 'zod';
import { AUDIT_THEMES } from '@pos/core/audit';
import { idSchema } from '../common.schemas';

const businessDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD');

export const auditFiltersSchema = z.object({
  theme: z.enum(AUDIT_THEMES).optional(),
  userId: idSchema.optional(),
  channel: z.literal('ASSISTANT').optional(),
  from: businessDay.optional(),
  to: businessDay.optional(),
});

export const auditPageSchema = z.object({
  filters: auditFiltersSchema.default({}),
  cursor: z.string().min(1).max(500).optional(),
  limit: z.number().int().positive().max(100).default(30),
});

export type AuditFiltersInput = z.input<typeof auditFiltersSchema>;
export type AuditPageInput = z.input<typeof auditPageSchema>;
