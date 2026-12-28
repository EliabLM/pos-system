import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';
import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { WITHOUT_CUSTOMER, customerName, type ReceivableCustomerView } from './accounts-receivable';
import { debtsCountLongText } from './opening-balance';

export const WITHOUT_CUSTOMER_PATH = 'sin-cliente';

export type AccountCustomer = (ReceivableCustomerView & { createdAt: string }) | null;
type StoreRef = { id: string; name: string };
export type DebtState = 'OVERDUE' | 'UPCOMING' | 'LATER' | 'UNDATED' | 'WRITTEN_OFF';

export const accountTitle = (customer: AccountCustomer): string => customerName({ customer });

export function accountSubtitle(customer: AccountCustomer): string {
  if (!customer) return 'Ventas viejas a crédito que se hicieron sin escoger cliente';
  const document = customer.document ? [customer.documentType, customer.document].filter(Boolean).join(' ') : null;
  const since = `Cliente desde ${paymentDay(customer.createdAt).split(' ').pop()}`;
  return [document, customer.phone ?? (document ? null : 'Sin teléfono'), since].filter(Boolean).join(' · ');
}

export function salesInStoresText(
  { salesCount, openingBalancesCount = 0, storesCount }: { salesCount: number; openingBalancesCount?: number; storesCount: number },
  store: StoreRef | null,
): string {
  if (salesCount + openingBalancesCount === 0) return '';
  const sales = debtsCountLongText({ salesCount, openingBalancesCount });
  if (store) return `${sales} en ${store.name}`;
  return `${sales} en ${storesCount === 1 ? '1 tienda' : `${storesCount} tiendas`}`;
}

export function summaryBadges(
  summary: { overdue: number; upcoming: { amount: number } },
  stillLost = 0,
): { text: string; tone: 'danger' | 'neutral' | 'muted' }[] {
  const badges: { text: string; tone: 'danger' | 'neutral' | 'muted' }[] = [];
  if (summary.overdue > 0) badges.push({ text: `Vencido ${formatPurchaseMoney(summary.overdue)}`, tone: 'danger' });
  if (summary.upcoming.amount > 0) {
    badges.push({ text: `Próximos 7 días: ${formatPurchaseMoney(summary.upcoming.amount)}`, tone: 'neutral' });
  }
  if (stillLost > 0) badges.push({ text: `Perdido ${formatPurchaseMoney(stillLost)}`, tone: 'muted' });
  return badges;
}

const TONES = {
  danger: 'border-transparent bg-red-500/10 text-red-600 dark:text-red-400',
  warning: 'border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-400',
  neutral: '',
} as const;

export function debtStateOf(state: DebtState): { label: string; className: string } {
  switch (state) {
    case 'OVERDUE':
      return { label: 'Vencida', className: TONES.danger };
    case 'UPCOMING':
      return { label: 'Vence pronto', className: TONES.warning };
    case 'LATER':
      return { label: 'Al día', className: TONES.neutral };
    case 'UNDATED':
      return { label: 'Sin vencimiento', className: TONES.neutral };
    case 'WRITTEN_OFF':
      return { label: 'Saldo perdido', className: 'border-transparent bg-muted text-muted-foreground' };
  }
}

export const debtDueText = ({ dueDate }: { dueDate: string | null }): string =>
  dueDate ? shortDay(dueDate, true) : 'Sin vencimiento';

export const debtSubtitle = ({ kind, saleDate, store }: { kind?: string; saleDate: string; store: StoreRef }): string =>
  kind === 'OPENING_BALANCE' ? `Saldo inicial · ${store.name}` : `Venta del ${shortDay(saleDate, true)} · ${store.name}`;

const bogota = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });

export const paymentDay = (iso: string): string => shortDay(bogota.format(new Date(iso)), true);

export function noDebtsText(customer: AccountCustomer, store: StoreRef | null): string {
  if (!customer) return 'No hay ventas sin cliente con saldo.';
  return store ? `${accountTitle(customer)} no te debe nada en ${store.name}.` : `${accountTitle(customer)} no te debe nada.`;
}

export const accountPathOf = (customer: { id: string } | null): string =>
  `/dashboard/accounts-receivable/${customer ? customer.id : WITHOUT_CUSTOMER_PATH}`;

const statusOf = (error: unknown): number | null =>
  typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : null;

export function accountErrorTextOf(error: unknown): { title: string; hint: string } {
  const status = statusOf(error);
  if (status === 404 || status === 422) return { title: 'No encontramos a ese cliente', hint: 'Puede que lo hayan borrado. Vuelve a Cuentas por cobrar.' };
  if (status === 403) {
    return { title: 'No tienes una tienda asignada', hint: 'Pídele al propietario que te asigne una para ver lo que te deben.' };
  }
  return { title: 'No se pudo cargar la cuenta', hint: 'Revisa tu conexión e inténtalo de nuevo.' };
}

export { WITHOUT_CUSTOMER };

export const paymentDebtLabel = ({
  sale,
  allocationId,
}: {
  sale: { saleNumber: string } | null;
  openingBalance: { id: string } | null;
  allocationId: string | null;
}): string => {
  const debt = sale ? sale.saleNumber : 'Saldo inicial';
  return allocationId ? `${debt} (repartido)` : debt;
};
