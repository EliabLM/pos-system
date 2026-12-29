import { shortDay } from '../../accounts-payable/features/accounts-payable';

export const WITHOUT_CUSTOMER = 'Sin cliente';

export interface ReceivableCustomerView {
  id: string;
  firstName: string;
  lastName: string;
  document: string | null;
  documentType: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface ReceivableRowView {
  customer: ReceivableCustomerView | null;
  balance: number;
  overdue: number;
  salesCount: number;
  openingBalancesCount: number;
  oldestDueDate: string | null;
}

export type ReceivableFilter = 'ALL' | 'OVERDUE' | 'LOST';

const FILTER_OF_QUERY: Record<string, ReceivableFilter> = { perdidos: 'LOST', vencidos: 'OVERDUE' };

export const filterFromQuery = (value: string | null): ReceivableFilter => (value ? (FILTER_OF_QUERY[value] ?? 'ALL') : 'ALL');

export const customerName = ({ customer }: { customer: ReceivableCustomerView | null }): string =>
  customer ? `${customer.firstName} ${customer.lastName}`.trim() : WITHOUT_CUSTOMER;

export function customerDetail(customer: ReceivableCustomerView | null): string {
  if (!customer) return 'Ventas viejas sin cliente';
  const document = customer.document ? [customer.documentType, customer.document].filter(Boolean).join(' ') : null;
  return [document, customer.phone ?? 'Sin teléfono'].filter(Boolean).join(' · ');
}

export function dueText({ overdue, oldestDueDate }: Pick<ReceivableRowView, 'overdue' | 'oldestDueDate'>): string {
  if (!oldestDueDate) return 'Sin vencimiento';
  return overdue > 0 ? shortDay(oldestDueDate) : `Vence ${shortDay(oldestDueDate)}`;
}

export const customersText = (count: number): string => (count === 1 ? '1 cliente' : `${count} clientes`);

export const totalHint = (
  { customers, openingBalances }: { customers: number; openingBalances?: { count: number } | null },
  store: { id: string; name: string } | null,
): string =>
  [customersText(customers), store?.name, openingBalances ? 'incluye saldos iniciales' : null].filter(Boolean).join(' · ');

export function overdueHint(summary: {
  overdue: number;
  overdueCustomers: number;
  withoutCustomer: { balance: number; overdue: number } | null;
}): string {
  if (summary.overdue <= 0) return 'Nada vencido';
  const counted = customersText(summary.overdueCustomers);
  return summary.withoutCustomer && summary.withoutCustomer.overdue > 0 ? `${counted}, contando «${WITHOUT_CUSTOMER}»` : counted;
}

export const visibleRows = <Row extends { overdue: number }>(rows: Row[], filter: ReceivableFilter): Row[] =>
  filter === 'OVERDUE' ? rows.filter((row) => row.overdue > 0) : rows;

export function footerText({
  shown,
  total,
  store,
}: {
  shown: number;
  total: number;
  store: { id: string; name: string } | null;
}): string {
  const count = shown === total ? customersText(total) : `${shown} de ${customersText(total)}`;
  return store ? `${count} en ${store.name}` : count;
}

export type ScreenState = 'loading' | 'error' | 'empty' | 'ready';

export function screenStateOf({
  isLoading,
  isPlaceholderData,
  error,
  hasData,
  owesNothing,
  filtered,
}: {
  isLoading: boolean;
  isPlaceholderData: boolean;
  error: unknown;
  hasData: boolean;
  owesNothing: boolean;
  filtered: boolean;
}): ScreenState {
  if (error) return 'error';
  if (isLoading || isPlaceholderData || !hasData) return 'loading';
  return owesNothing && !filtered ? 'empty' : 'ready';
}

const statusOf = (error: unknown): number | null =>
  typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : null;

export function errorTextOf(error: unknown): { title: string; hint: string } {
  const status = statusOf(error);
  if (status === 404) return { title: 'No encontramos esa tienda', hint: 'Puede que la hayan borrado. Escoge otra tienda o todas.' };
  if (status === 403) {
    return { title: 'No tienes una tienda asignada', hint: 'Pídele al propietario que te asigne una para ver lo que te deben.' };
  }
  return { title: 'No se pudo cargar lo que te deben', hint: 'Revisa tu conexión e inténtalo de nuevo.' };
}

export const storeLabel = ({ name, isActive }: { name: string; isActive: boolean }): string =>
  isActive ? name : `${name} (inactiva)`;

export function excelScopeNote({
  filter,
  storeName,
  ownStore = false,
}: {
  filter: ReceivableFilter;
  storeName: string | null;
  ownStore?: boolean;
}): string | null {
  if (filter !== 'OVERDUE') return null;
  const scope = storeName ?? (ownStore ? 'tu tienda' : 'todas las tiendas');
  return `El Excel trae todas las deudas de ${scope}, no solo las vencidas.`;
}
