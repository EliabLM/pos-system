import type { SaleStatus } from '@pos/core/prisma/browser';

export function shownSaleStatus({ status, overdue }: { status: SaleStatus | 'CREDIT'; overdue: boolean }): SaleStatus {
  if (overdue) return 'OVERDUE';
  return status === 'OVERDUE' || status === 'CREDIT' ? 'PENDING' : status;
}
