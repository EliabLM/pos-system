import type { SaleSummary } from '@pos/dto-types';

const STATUS_LABEL: Record<SaleSummary['status'], string> = {
  PAID: 'Pagada',
  CREDIT: 'A crédito',
  CANCELLED: 'Anulada',
};

/** What a sale is called on screen: a vencida is a venta a crédito past its due date. */
export const statusLabel = (sale: Pick<SaleSummary, 'status' | 'overdue'>) =>
  sale.overdue ? 'Vencida' : STATUS_LABEL[sale.status];

/** A business day (`AAAA-MM-DD`) written the Colombian way. */
export const day = (iso: string) => iso.split('-').reverse().join('/');
