import { ApiClientError, unwrap } from '@pos/api-client';
import type { CreateSaleRequest, StockShortage, UpdateSalePaymentRequest } from '@pos/dto-types';
import type { CreateSaleInput, UpdateSalePaymentInput } from '@/actions/sale/sale.schemas';
import { apiErrorMessage } from './errors';

export interface SaleListFilters {
  search?: string;
  status?: 'PAID' | 'PENDING' | 'OVERDUE' | 'CANCELLED';
  storeId?: string;
  customerId?: string;
  dateFrom?: string;
  dateTo?: string;
  minAmount?: number;
  maxAmount?: number;
}

export interface SaleListQuery {
  search?: string;
  status?: 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';
  storeId?: string;
  customerId?: string;
  from?: string;
  to?: string;
  minTotal?: number;
  maxTotal?: number;
  cursor?: string;
  limit?: number;
}

export class SaleStockError extends Error {
  constructor(
    message: string,
    readonly shortages: StockShortage[],
  ) {
    super(message);
  }
}

const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const asDate = (value: string | number | Date) => (value instanceof Date ? value : new Date(value));

export function toCreateSaleRequest({
  saleData,
  saleItems,
  salePayments,
  approveWithoutStock,
}: CreateSaleInput): CreateSaleRequest {
  return {
    storeId: saleData.storeId,
    sellerId: saleData.sellerId,
    customerId: saleData.customerId,
    status: saleData.status === 'PENDING' ? 'CREDIT' : 'PAID',
    ...(saleData.saleDate === undefined ? {} : { saleDate: asDate(saleData.saleDate as Date).toISOString() }),
    dueDate: saleData.dueDate ? localDay(asDate(saleData.dueDate as Date)) : null,
    notes: saleData.notes,
    items: saleItems.map(({ productId, unitMeasureId, quantity, unitPrice }) => ({
      productId,
      unitMeasureId,
      quantity,
      unitPrice,
    })),
    payments: (salePayments ?? []).map(({ paymentMethodId, amount, reference }) => ({
      paymentMethodId,
      amount,
      reference,
    })),
    ...(approveWithoutStock === undefined ? {} : { approveWithoutStock }),
  };
}

export const SALE_PAGE_SIZE = 50;

export function toSaleListQuery(filters: SaleListFilters | undefined, cursor: string | undefined): SaleListQuery {
  const query: SaleListQuery = {
    search: filters?.search || undefined,
    status: filters?.status === 'PENDING' ? 'CREDIT' : filters?.status,
    storeId: filters?.storeId,
    customerId: filters?.customerId,
    from: filters?.dateFrom,
    to: filters?.dateTo,
    minTotal: filters?.minAmount,
    maxTotal: filters?.maxAmount,
    cursor,
    limit: SALE_PAGE_SIZE,
  };
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined)) as SaleListQuery;
}

export function toUpdateSalePaymentRequest({
  amount,
  reference,
  notes,
  paymentDate,
}: UpdateSalePaymentInput): UpdateSalePaymentRequest {
  return {
    amount,
    reference,
    notes,
    ...(paymentDate === undefined ? {} : { paymentDate: asDate(paymentDate as Date).toISOString() }),
  };
}

export function toSaleNotice(error: unknown): Error {
  if (error instanceof ApiClientError && error.problem.shortages?.length) {
    return new SaleStockError(error.problem.detail, error.problem.shortages);
  }
  if (error instanceof ApiClientError) return error;
  return new Error(apiErrorMessage(error));
}

export async function callSalesApi<Data>(request: Promise<{ data?: Data; error?: unknown; response: Response }>) {
  try {
    return await unwrap(request);
  } catch (error) {
    throw toSaleNotice(error);
  }
}
