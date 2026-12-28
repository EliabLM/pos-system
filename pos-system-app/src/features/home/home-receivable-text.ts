import type { AccountsReceivable } from '@pos/dto-types';

import { customerCountText, WITHOUT_CUSTOMER } from '@/features/accounts-receivable/figures';

export function overdueHint(summary: Pick<AccountsReceivable['summary'], 'overdue' | 'overdueCustomers' | 'withoutCustomer'>): string {
  if (summary.overdue <= 0) return 'Nada vencido';
  const counted = customerCountText(summary.overdueCustomers);
  return summary.withoutCustomer && summary.withoutCustomer.overdue > 0 ? `${counted}, contando «${WITHOUT_CUSTOMER}»` : counted;
}

export const RECEIVABLE_NOTE = 'Lo que te deben tus clientes.';
export const RECEIVABLE_FAILURE = 'No se pudo cargar lo que te deben.';
