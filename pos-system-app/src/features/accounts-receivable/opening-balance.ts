import { dayText } from '../accounts-payable/figures';
import { purchaseMoney } from '../purchases/purchase-payments';

export const OPENING_BALANCE_NOTICE = 'No es una venta: no mueve el stock ni cuenta como ganancia. Sus abonos sí entran en el turno.';
export const OPENING_BALANCE_DUE_HINT = 'Puede ser pasada: entonces sale vencido.';

export function dueDateHint(dueDate: string, today: string): string {
  if (!dueDate || dueDate >= today) return OPENING_BALANCE_DUE_HINT;
  return `Ya pasó: saldrá vencido desde el ${dayText(dueDate)}.`;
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

export function splitDocument(text: string): { document: string | null; documentType: string | null } {
  const trimmed = text.trim();
  if (!trimmed) return { document: null, documentType: null };
  const match = /^([A-Za-z]+)\.?\s+(.+)$/.exec(trimmed);
  const type = match?.[1]?.toUpperCase();
  const typed = Boolean(match && type && DOCUMENT_TYPES.includes(type));
  const number = (typed ? (match?.[2] ?? '') : trimmed).replace(/[\s.,]/g, '');
  if (!number) return { document: null, documentType: null };
  return { documentType: typed && type ? type : 'CC', document: number };
}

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

export const createdText = ({ amount, dueDate }: { amount: number; dueDate: string }): string =>
  `Saldo inicial anotado: ${purchaseMoney(amount)}, vence el ${dayText(dueDate)}.`;

export const deleteText = (amount: number): string =>
  `Deja de contar en Cuentas por cobrar: ya no debe estos ${purchaseMoney(amount)}. Queda en la Bitácora.`;

const bogota = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });

export const notedText = ({ createdAt, createdBy }: { createdAt: string; createdBy: { name: string } }): string =>
  `${dayText(bogota.format(new Date(createdAt)))} · ${createdBy.name}`;
