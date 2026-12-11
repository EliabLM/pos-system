import { unwrap } from '@pos/api-client';
import type { ProductDetail, StockEntryRequest } from '@pos/dto-types';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

/** An Entrada adds units; an Ajuste leaves the stock at the counted quantity. */
export type StockWrite = 'entry' | 'adjustment';

export interface StockInput {
  quantity: number;
  /** Empty: without a note. */
  reason: string;
}

/** Records an Entrada or an Ajuste of one product (owner only). */
export const useRecordStock = (productId: string, write: StockWrite) =>
  useIdempotentMutation(
    ({ quantity, reason }: StockInput, key: string) => {
      const body: StockEntryRequest = { items: [{ productId, quantity }], ...(reason ? { reason } : {}) };
      const params = { header: { 'Idempotency-Key': key } };
      return unwrap(
        write === 'entry'
          ? api.POST('/api/v1/stock-movements/entries', { params, body })
          : api.POST('/api/v1/stock-movements/adjustments', { params, body }),
      );
    },
    {
      // The new stock is on screen at once, without waiting to read the product again.
      onSuccess: ({ movements }) => {
        const [movement] = movements;
        if (!movement) return;
        queryClient.setQueryData<ProductDetail>(
          ['product', productId],
          (product) => product && { ...product, currentStock: movement.newStock },
        );
      },
      // Refused or not, what is on screen may be old. In doubt nothing is read
      // again: the form offers to retry, and one failure is said once.
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        void queryClient.invalidateQueries({ queryKey: ['product', productId] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
      },
    },
  );
