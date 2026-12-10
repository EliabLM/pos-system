import type { SaleStatus } from '@pos/core/prisma/browser';

/**
 * The status the web shows for a sale. «Vencida» is the `overdue` the core
 * computes (#366); the stored OVERDUE is an old status that means a crédito.
 */
export function shownSaleStatus({ status, overdue }: { status: SaleStatus; overdue: boolean }): SaleStatus {
  if (overdue) return 'OVERDUE';
  return status === 'OVERDUE' ? 'PENDING' : status;
}
