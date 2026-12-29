import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';

export interface CreditWarningView {
  overdue: number;
  lost: number;
  store: { id: string; name: string } | null;
}

export const CREDIT_WARNING_ERROR = 'No se pudo revisar si debe algo. Puedes vender igual.';

export type CreditWarningState = 'none' | 'checking' | 'warning' | 'error';

export function creditWarningOf(data: CreditWarningView | undefined | null): CreditWarningView | null {
  if (!data || (data.overdue <= 0 && data.lost <= 0)) return null;
  return data;
}

export function creditWarningText(
  { overdue, lost, store }: CreditWarningView,
  forApproval: boolean,
): { title: string; hint: string } {
  const parts: string[] = [];
  if (overdue > 0) parts.push(`${formatPurchaseMoney(overdue)} vencidos`);
  if (lost > 0) parts.push(`${formatPurchaseMoney(lost)} perdidos`);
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
  isPlaceholderData?: boolean;
  data: CreditWarningView | undefined;
}): CreditWarningState {
  if (!input.credit || !input.customerId) return 'none';
  if (input.isLoading || input.isPlaceholderData) return 'checking';
  if (input.isError || !input.data) return 'error';
  return creditWarningOf(input.data) ? 'warning' : 'none';
}
