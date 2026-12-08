import type { PaymentType } from '@/generated/prisma/browser';

export const PAYMENT_TYPE_LABELS: Record<PaymentType, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
  CREDIT: 'Crédito',
  CHECK: 'Cheque',
  OTHER: 'Otro',
};

const isPaymentType = (type: string): type is PaymentType => type in PAYMENT_TYPE_LABELS;

export const paymentTypeLabel = (type: string): string =>
  isPaymentType(type) ? PAYMENT_TYPE_LABELS[type] : type;

// Customers store 'Passport'; the other document types are already Spanish.
export const documentTypeLabel = (type: string | null): string | null =>
  type === 'Passport' ? 'Pasaporte' : type;
