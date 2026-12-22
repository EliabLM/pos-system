import type { CreatePendingSaleRequest } from '@pos/dto-types';
import type { CreateSaleInput } from '@/actions/sale/sale.schemas';
import { toCreateSaleRequest } from './sales';

export const PENDING_SALES_SHOWN = 50;

export function toPendingSaleRequest(input: CreateSaleInput): CreatePendingSaleRequest {
  const sale = toCreateSaleRequest(input);
  return {
    sellerId: sale.sellerId,
    customerId: sale.customerId,
    status: sale.status,
    dueDate: sale.dueDate,
    notes: sale.notes,
    items: sale.items,
    payments: sale.payments,
  };
}
