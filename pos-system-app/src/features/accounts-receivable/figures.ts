import { purchaseMoney } from '../purchases/purchase-payments';
import { dayText } from '../accounts-payable/figures';

export const WITHOUT_CUSTOMER = 'Sin cliente';
export const WITHOUT_CUSTOMER_TARGET = 'sin-cliente';

export type ReceivableFilter = 'ALL' | 'OVERDUE' | 'LOST';
export type DebtTone = 'danger' | 'warning' | 'plain';

interface StoreRef {
  id: string;
  name: string;
}

interface Person {
  firstName: string;
  lastName: string;
  document: string | null;
  documentType: string | null;
  phone: string | null;
}

export const customerCountText = (count: number): string => (count === 1 ? '1 cliente' : `${count} clientes`);

export function debtsCountText({ salesCount, openingBalancesCount }: { salesCount: number; openingBalancesCount: number }): string {
  const sales = salesCount === 1 ? '1 venta' : `${salesCount} ventas`;
  const openings = openingBalancesCount === 1 ? '1 saldo inicial' : `${openingBalancesCount} saldos iniciales`;
  if (openingBalancesCount === 0) return sales;
  if (salesCount === 0) return openings;
  return `${sales} y ${openings}`;
}

export function rowDueText({ overdue, oldestDueDate }: { overdue: number; oldestDueDate: string | null }): string {
  if (!oldestDueDate) return 'Sin vencimiento';
  return overdue > 0 ? `Desde el ${dayText(oldestDueDate)}` : `Vence el ${dayText(oldestDueDate)}`;
}

export const rowSubtitle = (row: { overdue: number; oldestDueDate: string | null; salesCount: number; openingBalancesCount: number }): string =>
  `${rowDueText(row)} · ${debtsCountText(row)}`;

export const customerName = (customer: Pick<Person, 'firstName' | 'lastName'> | null): string =>
  customer ? `${customer.firstName} ${customer.lastName}`.trim() : WITHOUT_CUSTOMER;

export const totalHint = (
  { customers, openingBalances }: { customers: number; openingBalances: { count: number } | null },
  store: StoreRef | null,
): string => [customerCountText(customers), store?.name, openingBalances ? 'incluye saldos iniciales' : null].filter(Boolean).join(' · ');

export const visibleRows = <Row extends { overdue: number }>(rows: Row[], filter: ReceivableFilter): Row[] =>
  filter === 'OVERDUE' ? rows.filter((row) => row.overdue > 0) : rows;

export function footerText({ shown, total, store }: { shown: number; total: number; store: StoreRef | null }): string {
  const count = shown === total ? customerCountText(total) : `${shown} de ${customerCountText(total)}`;
  return store ? `${count} en ${store.name}` : count;
}

export const accountTitle = customerName;

export function accountSubtitle(customer: Person | null): string {
  if (!customer) return '';
  const document = customer.document ? [customer.documentType, customer.document].filter(Boolean).join(' ') : null;
  return [document, customer.phone ?? (document ? null : 'Sin teléfono')].filter(Boolean).join(' · ');
}

export function debtStateOf(state: 'OVERDUE' | 'UPCOMING' | 'LATER' | 'UNDATED' | 'WRITTEN_OFF'): { label: string; tone: DebtTone } {
  switch (state) {
    case 'OVERDUE':
      return { label: 'Vencida', tone: 'danger' };
    case 'UPCOMING':
      return { label: 'Vence pronto', tone: 'warning' };
    case 'LATER':
      return { label: 'Al día', tone: 'plain' };
    case 'UNDATED':
      return { label: 'Sin vencimiento', tone: 'plain' };
    case 'WRITTEN_OFF':
      return { label: 'Perdido', tone: 'plain' };
  }
}

interface DebtView {
  kind: 'SALE' | 'OPENING_BALANCE';
  saleNumber: string | null;
  store: StoreRef;
  dueDate: string | null;
  total: number;
  paid: number;
  state: 'OVERDUE' | 'UPCOMING' | 'LATER' | 'UNDATED';
}

export const debtTitle = (debt: Pick<DebtView, 'kind' | 'saleNumber' | 'store'>): string =>
  debt.kind === 'OPENING_BALANCE' ? `Saldo inicial · ${debt.store.name}` : `${debt.saleNumber} · ${debt.store.name}`;

export function debtLine(debt: Pick<DebtView, 'dueDate' | 'total' | 'paid' | 'state'>): string {
  const due = !debt.dueDate ? 'Sin vencimiento' : `${debt.state === 'OVERDUE' ? 'Venció' : 'Vence'} el ${dayText(debt.dueDate)}`;
  const amounts = debt.paid > 0 ? `abonado ${purchaseMoney(debt.paid)} de ${purchaseMoney(debt.total)}` : `de ${purchaseMoney(debt.total)}`;
  return `${due} · ${amounts}`;
}

const bogota = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });

export const bogotaDay = (iso: string): string => bogota.format(new Date(iso));

export const paymentTitle = (payment: { paymentDate: string; paymentMethod: { name: string } }): string =>
  `${dayText(bogotaDay(payment.paymentDate))} · ${payment.paymentMethod.name}`;

export const paymentSubtitle = (payment: {
  sale: { saleNumber: string } | null;
  store: { name: string };
  allocationId: string | null;
}): string => {
  const debt = payment.sale ? payment.sale.saleNumber : 'Saldo inicial';
  return payment.allocationId ? `${debt} (repartido)` : `${debt} · ${payment.store.name}`;
};

export function noDebtsText(customer: Pick<Person, 'firstName' | 'lastName'> | null, store: StoreRef | null): string {
  if (!customer) return 'No hay ventas sin cliente con saldo.';
  return store ? `${customerName(customer)} no te debe nada en ${store.name}.` : `${customerName(customer)} no te debe nada.`;
}
