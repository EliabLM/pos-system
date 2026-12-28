import type { AbonoChanges, EditablePayment, NewAbono } from './sale-payment-form-dialog';

export type AbonoAttempt =
  | { kind: 'create'; abono: NewAbono }
  | { kind: 'update'; paymentId: string; changes: AbonoChanges };

export interface AbonoFormValues {
  methodId: string;
  amount: number | undefined;
  reference: string;
  notes: string;
}

export function abonoAttemptOf(payment: EditablePayment | undefined, form: AbonoFormValues): AbonoAttempt | null {
  if (form.amount === undefined || !(form.amount > 0)) return null;
  const reference = form.reference || null;
  const notes = form.notes || null;
  if (payment) return { kind: 'update', paymentId: payment.id, changes: { amount: form.amount, reference, notes } };
  if (!form.methodId) return null;
  return { kind: 'create', abono: { paymentMethodId: form.methodId, amount: form.amount, reference, notes } };
}

export async function discardAfterReread(reread: () => Promise<unknown>, forget: () => void): Promise<boolean> {
  try {
    await reread();
  } catch {
    return false;
  }
  forget();
  return true;
}

export const canCloseAbonoDialog = ({ frozen, pending }: { frozen: boolean; pending: boolean }): boolean => !frozen && !pending;
