import type { CreatePurchaseRequest, Product, Supplier } from '@pos/dto-types';

import { typedAmount } from '@/features/expenses/format';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';

export const MAX_QUANTITY = 1_000_000;

export interface PurchaseLine {
  productId: string;
  name: string;
  quantity: string;
  unitCost: string;
}

export interface PurchaseDraft {
  date: string;
  supplier: Pick<Supplier, 'id' | 'name'> | null;
  lines: PurchaseLine[];
  notes: string;
}

export interface LineErrors {
  quantity: string | null;
  unitCost: string | null;
}

export const lineFor = (product: Product): PurchaseLine => ({
  productId: product.id,
  name: product.name,
  quantity: '1',
  unitCost: typedAmount.format(product.costPrice ?? 0),
});

export const quantityOf = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : 0);

const costOf = (text: string) => (text.trim() === '' ? 0 : parseAmount(text));

export const subtotalOf = (line: PurchaseLine) =>
  (quantityOf(line.quantity) * Math.round((costOf(line.unitCost) ?? 0) * 100)) / 100;

export const totalOf = (lines: PurchaseLine[]) =>
  lines.reduce((sum, line) => sum + Math.round(subtotalOf(line) * 100), 0) / 100;

export const lineErrors = (line: PurchaseLine): LineErrors => {
  const quantity = quantityOf(line.quantity);
  return {
    quantity:
      quantity < 1
        ? 'La cantidad debe ser mayor a 0'
        : quantity > MAX_QUANTITY
          ? 'La cantidad no puede pasar de 1.000.000'
          : null,
    unitCost: costOf(line.unitCost) === null ? 'Revisa el precio' : null,
  };
};

function dateError(day: string | null, today: string): string | null {
  if (!day) return 'Fecha inválida';
  return day > today ? 'La fecha no puede ser futura' : null;
}

export function checkPurchase(draft: PurchaseDraft, today: string) {
  const day = parseDay(draft.date);
  const errors = {
    date: dateError(day, today),
    supplier: draft.supplier ? null : 'Debes seleccionar un proveedor',
    lines: draft.lines.length ? null : 'Debes agregar al menos un producto a la compra',
  };
  const invalid =
    Object.values(errors).some(Boolean) || draft.lines.some((line) => Object.values(lineErrors(line)).some(Boolean));
  if (invalid || !day || !draft.supplier) return { errors, body: null };

  const notes = draft.notes.trim();
  const body: CreatePurchaseRequest = {
    supplierId: draft.supplier.id,
    ...(day !== today ? { purchaseDate: `${day}T12:00:00-05:00` } : {}),
    ...(notes ? { notes } : {}),
    items: draft.lines.map((line) => ({
      productId: line.productId,
      quantity: quantityOf(line.quantity),
      unitCost: costOf(line.unitCost) ?? 0,
    })),
  };
  return { errors, body };
}
