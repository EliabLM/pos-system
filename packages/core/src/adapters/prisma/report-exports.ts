import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { checkReportExport, exportableByAdmin, type ReportExportFilters } from '../../domain/report-export.js';
import { audit } from './audit.js';
import { inTransaction, type WriteDb } from './bitacora.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REPORT_STORE_NOT_FOUND_MESSAGE = 'Tienda no encontrada';

export async function exportReport<File>(
  db: WriteDb,
  actor: Actor,
  input: { report: string; filters: ReportExportFilters },
  build: (tx: Prisma.TransactionClient, filters: ReportExportFilters) => File | Promise<File>,
): Promise<File> {
  if (!exportableByAdmin(input.report)) assertOwner(actor);
  const checked = checkReportExport(input);
  const { report } = checked;
  const filters: ReportExportFilters =
    actor.role === 'ADMIN' && actor.storeId ? { ...checked.filters, storeId: actor.storeId } : checked.filters;
  return inTransaction(db, async (tx: Prisma.TransactionClient) => {
    if (filters.storeId !== undefined) {
      if (!UUID.test(filters.storeId)) throw new RuleError('NOT_FOUND', REPORT_STORE_NOT_FOUND_MESSAGE);
      const store = await tx.store.findFirst({
        where: { id: filters.storeId, organizationId: actor.organizationId },
        select: { id: true },
      });
      if (!store) throw new RuleError('NOT_FOUND', REPORT_STORE_NOT_FOUND_MESSAGE);
    }
    await audit(tx, actor, 'report.exported', {
      targetType: 'report',
      targetId: null,
      storeId: filters.storeId ?? null,
      newValues: { report, filters: { ...filters } },
    });
    return build(tx, filters);
  });
}
