import { unwrap } from '@pos/api-client';
import type { ProductDetail, StockEntryRequest } from '@pos/dto-types';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';
import { fetchProduct } from './use-product';

export type StockWrite = 'entry' | 'adjustment';

export interface StockInput {
  quantity: number;
  reason: string;
}

export async function rereadStock(productId: string) {
  queryClient.setQueryData(['product', productId], await fetchProduct(productId));
  void queryClient.invalidateQueries({ queryKey: ['products'] });
}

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
      onSuccess: ({ movements }) => {
        const [movement] = movements;
        if (!movement) return;
        queryClient.setQueryData<ProductDetail>(
          ['product', productId],
          (product) => product && { ...product, currentStock: movement.newStock },
        );
      },
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        void queryClient.invalidateQueries({ queryKey: ['product', productId] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        void queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      },
    },
  );
