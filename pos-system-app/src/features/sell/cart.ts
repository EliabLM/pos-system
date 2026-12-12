import type { CreateSaleRequest, Product } from '@pos/dto-types';

export interface CartLine {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  available: number;
}

export type Cart = CartLine[];

export function addOne(cart: Cart, product: Product): Cart {
  const line = cart.find((item) => item.productId === product.id);
  if (!line) {
    return [
      ...cart,
      { productId: product.id, name: product.name, unitPrice: product.salePrice, quantity: 1, available: product.currentStock },
    ];
  }
  return changeQuantity(cart, product.id, 1);
}

export function changeQuantity(cart: Cart, productId: string, delta: 1 | -1): Cart {
  return cart.flatMap((line) => {
    if (line.productId !== productId) return [line];
    const quantity = line.quantity + delta;
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}

const cents = (amount: number) => Math.round(amount * 100);

export const totalOf = (cart: Cart) => cart.reduce((sum, line) => sum + cents(line.unitPrice) * line.quantity, 0) / 100;

export interface PaymentDraft {
  paymentMethodId: string;
  amount: number | null;
  empty: boolean;
}

export type SaleMode = 'PAID' | 'CREDIT';

export type Checked = { ok: true; payments: CreateSaleRequest['payments'] } | { ok: false; message: string };

export function checkPayments(mode: SaleMode, total: number, all: PaymentDraft[], format: (amount: number) => string): Checked {
  const drafts = mode === 'CREDIT' ? all.filter((draft) => !draft.empty) : all;
  const only = drafts.length === 1 ? drafts[0] : undefined;
  if (mode === 'PAID' && only?.empty) return { ok: true, payments: [{ paymentMethodId: only.paymentMethodId, amount: total }] };
  if (drafts.some((draft) => draft.amount === null || draft.amount <= 0)) {
    return { ok: false, message: 'Escribe el monto de cada pago' };
  }
  const payments = drafts.map((draft) => ({ paymentMethodId: draft.paymentMethodId, amount: draft.amount ?? 0 }));
  const paid = payments.reduce((sum, payment) => sum + cents(payment.amount), 0);
  const due = cents(total);
  if (mode === 'PAID' && paid === 0) return { ok: false, message: 'Una venta pagada necesita al menos un pago' };
  if (paid > due) return { ok: false, message: `Los pagos superan el total en ${format((paid - due) / 100)}` };
  if (mode === 'PAID' && paid < due) {
    return { ok: false, message: `Los pagos deben sumar el total: faltan ${format((due - paid) / 100)}` };
  }
  return { ok: true, payments };
}
