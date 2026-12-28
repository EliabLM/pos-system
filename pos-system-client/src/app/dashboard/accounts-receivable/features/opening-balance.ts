import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';

export const OPENING_BALANCE_SEGMENT = 'saldos-iniciales';

export const openingBalancePath = (id: string): string => `/dashboard/accounts-receivable/${OPENING_BALANCE_SEGMENT}/${id}`;

const openingText = (count: number): string => (count === 1 ? '1 saldo inicial' : `${count} saldos iniciales`);

export function debtsCountText({ salesCount, openingBalancesCount }: { salesCount: number; openingBalancesCount: number }): string {
  if (openingBalancesCount === 0) return String(salesCount);
  if (salesCount === 0) return openingText(openingBalancesCount);
  return `${salesCount + openingBalancesCount} (${openingText(openingBalancesCount)})`;
}

export function debtsCountLongText({ salesCount, openingBalancesCount }: { salesCount: number; openingBalancesCount: number }): string {
  const sales = salesCount === 1 ? '1 venta' : `${salesCount} ventas`;
  if (openingBalancesCount === 0) return sales;
  if (salesCount === 0) return openingText(openingBalancesCount);
  return `${sales} y ${openingText(openingBalancesCount)}`;
}

export const OPENING_BALANCE_DUE_HINT = 'Puede ser una fecha pasada: entonces sale vencido.';

export function dueDateHint(dueDate: string, today: string): string {
  if (!dueDate || dueDate >= today) return OPENING_BALANCE_DUE_HINT;
  return `Ya pasó: saldrá vencido desde el ${shortDay(dueDate)}.`;
}

export interface NewCustomerDraft {
  name: string;
  document: string;
  phone: string;
}

export interface OpeningBalanceDraft {
  customerId: string | null;
  newCustomer: NewCustomerDraft | null;
  storeId: string;
  amount: number;
  dueDate: string;
}

export interface OpeningBalanceErrors {
  customer: string | null;
  name: string | null;
  store: string | null;
  amount: string | null;
  dueDate: string | null;
}

export function splitFullName(name: string): { firstName: string; lastName: string } | null {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  return { firstName: words[0] ?? '', lastName: words.slice(1).join(' ') };
}

const DOCUMENT_TYPES = ['CC', 'NIT', 'CE'];

const documentNumber = (text: string): string => text.replace(/[\s.,]/g, '');

export function splitDocument(text: string): { document: string | null; documentType: string | null } {
  const trimmed = text.trim();
  if (!trimmed) return { document: null, documentType: null };
  const match = /^([A-Za-z]+)\.?\s+(.+)$/.exec(trimmed);
  const type = match?.[1]?.toUpperCase();
  const number = documentNumber(match && type && DOCUMENT_TYPES.includes(type) ? (match[2] ?? '') : trimmed);
  if (!number) return { document: null, documentType: null };
  return { documentType: match && type && DOCUMENT_TYPES.includes(type) ? type : 'CC', document: number };
}

export const SEARCH_FAILED_MESSAGE = 'No pude buscar clientes. Revisa tu conexión.';

export function openingBalanceErrors(draft: OpeningBalanceDraft): OpeningBalanceErrors {
  return {
    customer: draft.customerId || draft.newCustomer ? null : 'Escoge un cliente o créalo aquí mismo.',
    name: draft.newCustomer && !splitFullName(draft.newCustomer.name) ? 'Escribe el nombre y el apellido.' : null,
    store: draft.storeId ? null : 'Escoge la tienda donde le fió.',
    amount: Number.isFinite(draft.amount) && draft.amount > 0 ? null : 'Escribe un monto mayor que 0.',
    dueDate: draft.dueDate ? null : 'Escribe cuándo vence.',
  };
}

export const hasErrors = (errors: OpeningBalanceErrors): boolean => Object.values(errors).some((error) => error !== null);

export function newCustomerBody(draft: NewCustomerDraft) {
  const name = splitFullName(draft.name);
  if (!name) return null;
  const phone = draft.phone.trim();
  return { ...name, ...splitDocument(draft.document), phone: phone || null };
}

export const createdToast = ({
  customerName,
  amount,
  storeName,
  dueDate,
}: {
  customerName: string;
  amount: number;
  storeName: string;
  dueDate: string;
}): string => `Saldo inicial anotado: ${customerName} debe ${formatPurchaseMoney(amount)} en ${storeName}, vence el ${shortDay(dueDate)}.`;

export const deleteText = (customerName: string, amount: number): string =>
  `Deja de contar en Cuentas por cobrar: ${customerName} ya no debe estos ${formatPurchaseMoney(amount)}. Queda en la Bitácora.`;

export interface EditableBalance {
  customer: { id: string };
  store: { id: string };
  amount: number;
  dueDate: string;
  notes: string | null;
}

export function changedBalance(
  balance: EditableBalance,
  form: { customerId: string; storeId: string; amount: number; dueDate: string; notes: string },
): Partial<{ customerId: string; storeId: string; amount: number; dueDate: string; notes: string | null }> {
  const notes = form.notes.trim() || null;
  return {
    ...(form.customerId !== balance.customer.id ? { customerId: form.customerId } : {}),
    ...(form.storeId !== balance.store.id ? { storeId: form.storeId } : {}),
    ...(form.amount !== balance.amount ? { amount: form.amount } : {}),
    ...(form.dueDate !== balance.dueDate ? { dueDate: form.dueDate } : {}),
    ...(notes !== balance.notes ? { notes } : {}),
  };
}

const bogota = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });

export const notedText = ({ createdAt, createdBy }: { createdAt: string; createdBy: { name: string } }): string =>
  `${shortDay(bogota.format(new Date(createdAt)), true)} · ${createdBy.name}`;

export const OPENING_BALANCE_NOTICE = 'No es una venta: no mueve el stock ni cuenta como ganancia. Sus abonos sí entran en el turno de quien los recibe.';

export function abonoShiftNotice(status: string | null): string | null {
  if (status === 'OPEN') return null;
  if (status === 'CLOSING') return 'Tu turno está en cierre. Termina de cerrarlo en Turnos y abre otro para recibir abonos.';
  return 'Necesitas un turno abierto para recibir abonos: el abono entra en tu turno. Ábrelo en Turnos.';
}
