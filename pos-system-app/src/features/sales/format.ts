import type { SaleSummary } from '@pos/dto-types';

const STATUS_LABEL: Record<SaleSummary['status'], string> = {
  PAID: 'Pagada',
  CREDIT: 'A crédito',
  CANCELLED: 'Anulada',
};

export const isWrittenOff = (sale: Pick<SaleSummary, 'balance' | 'writeOff'>) => sale.writeOff !== null && sale.balance > 0;

export const statusLabel = (sale: Pick<SaleSummary, 'status' | 'overdue' | 'balance' | 'writeOff'>) =>
  isWrittenOff(sale) ? 'Saldo perdido' : sale.overdue ? 'Vencida' : STATUS_LABEL[sale.status];

export const day = (iso: string) => iso.split('-').reverse().join('/');

export const paymentDay = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' });
