import type { AuditLogDetail, AuditLogEntry } from '@pos/dto-types';
import type { AuditTheme } from '@pos/core/audit';

export const AUDIT_PAGE_SIZE = 30;

export type AuditEntry = AuditLogEntry;
export type AuditDetail = AuditLogDetail;

export interface AuditFiltersInput {
  theme?: AuditTheme;
  userId?: string;
  channel?: 'ASSISTANT';
  from?: string;
  to?: string;
}

export const toAuditQuery = (filters: AuditFiltersInput, cursor: string | undefined) => ({
  ...(filters.theme ? { theme: filters.theme } : {}),
  ...(filters.userId ? { userId: filters.userId } : {}),
  ...(filters.channel ? { channel: filters.channel } : {}),
  ...(filters.from ? { from: filters.from } : {}),
  ...(filters.to ? { to: filters.to } : {}),
  ...(cursor ? { cursor } : {}),
  limit: AUDIT_PAGE_SIZE,
});
