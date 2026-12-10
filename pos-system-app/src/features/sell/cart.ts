import type { CreateSaleRequest, Product } from '@pos/dto-types';

/** A product in the cart, at the price the API listed it. */
export interface CartLine {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  /** Units on hand when it was added: the cart asks for more only when the sale may go for approval. */
  available: number;
}

export type Cart = CartLine[];

/**
 * Adds one unit of `product`. Without `beyondStock` an out-of-stock product, or
 * one already at its stock, stays as it is; with it (an administrator, who may
 * send the sale for approval) the cart asks for more than there is.
 */
export function addOne(cart: Cart, product: Product, beyondStock = false): Cart {
  if (product.currentStock <= 0 && !beyondStock) return cart;
  const line = cart.find((item) => item.productId === product.id);
  if (!line) {
    return [
      ...cart,
      { productId: product.id, name: product.name, unitPrice: product.salePrice, quantity: 1, available: product.currentStock },
    ];
  }
  return changeQuantity(cart, product.id, 1, beyondStock);
}

/** One unit more or less; at zero the line leaves the cart. Past the stock only with `beyondStock`. */
export function changeQuantity(cart: Cart, productId: string, delta: 1 | -1, beyondStock = false): Cart {
  return cart.flatMap((line) => {
    if (line.productId !== productId) return [line];
    const quantity = beyondStock ? line.quantity + delta : Math.min(line.quantity + delta, line.available);
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}

/** In whole cents, so 3 × 33.33 is exactly 99.99. */
const cents = (amount: number) => Math.round(amount * 100);

export const totalOf = (cart: Cart) => cart.reduce((sum, line) => sum + cents(line.unitPrice) * line.quantity, 0) / 100;

/** A payment as the form holds it: `amount` is `null` while empty or not a number. */
export interface PaymentDraft {
  paymentMethodId: string;
  amount: number | null;
  /** Whether the amount field is empty. */
  empty: boolean;
}

export type SaleMode = 'PAID' | 'CREDIT';

export type Checked = { ok: true; payments: CreateSaleRequest['payments'] } | { ok: false; message: string };

/**
 * The payments to send, or what is wrong with them. A paid sale with a single
 * payment left empty pays the total; otherwise every amount is typed, and a
 * paid sale's payments add up exactly to the total. A venta a crédito may carry
 * a first payment, never more than the total; its empty rows are left out.
 */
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
