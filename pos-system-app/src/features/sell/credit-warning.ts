import type { CreditWarning } from '@pos/dto-types';

import { money } from '../shift/format';

export const CREDIT_WARNING_ERROR = 'No se pudo revisar si debe algo. Puedes vender igual.';

export type CreditWarningState = 'none' | 'checking' | 'warning' | 'error';

export function creditWarningOf(data: CreditWarning | undefined | null): CreditWarning | null {
  if (!data || (data.overdue <= 0 && data.lost <= 0)) return null;
  return data;
}

export function creditWarningText(
  { overdue, lost, store }: CreditWarning,
  forApproval: boolean,
): { title: string; hint: string } {
  const parts: string[] = [];
  if (overdue > 0) parts.push(`${money.format(overdue)} vencidos`);
  if (lost > 0) parts.push(`${money.format(lost)} perdidos`);
  const lead = overdue > 0 ? 'Debe' : 'Tiene';
  const joined = overdue > 0 && lost > 0 ? `${parts[0]} y tiene ${parts[1]}` : parts.join('');
  const where = store ? ` en ${store.name}` : '';
  return {
    title: `${lead} ${joined}${where}.`,
    hint: forApproval ? 'Puedes enviarla a aprobación igual.' : 'Puedes seguir con la venta.',
  };
}

export function creditWarningState(input: {
  credit: boolean;
  customerId: string | null;
  isLoading: boolean;
  isError: boolean;
  data: CreditWarning | undefined;
}): CreditWarningState {
  if (!input.credit || !input.customerId) return 'none';
  if (input.isLoading) return 'checking';
  if (input.isError || !input.data) return 'error';
  return creditWarningOf(input.data) ? 'warning' : 'none';
}
