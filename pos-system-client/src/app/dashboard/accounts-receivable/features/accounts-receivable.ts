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
  oldestDueDate: string | null;
}

export type ReceivableFilter = 'ALL' | 'OVERDUE';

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

export const totalHint = ({ customers }: { customers: number }, store: { id: string; name: string } | null): string =>
  store ? `${customersText(customers)} · ${store.name}` : customersText(customers);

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
