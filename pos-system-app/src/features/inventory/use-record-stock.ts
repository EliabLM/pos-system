import { unwrap } from '@pos/api-client';
import type { ProductDetail, StockEntryRequest } from '@pos/dto-types';

import { fetchProduct } from '@/features/products/use-product';
import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';
import type { MovementType } from './format';

export interface StockInput {
  type: MovementType;
  productId: string;
  quantity: number;
  reason: string;
  reference: string;
}

export async function rereadStock(productId: string) {
  queryClient.setQueryData(['product', productId], await fetchProduct(productId));
  void queryClient.invalidateQueries({ queryKey: ['products'] });
  void queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
}

function send({ type, productId, quantity, reason, reference }: StockInput, key: string) {
  const body: StockEntryRequest = {
    items: [{ productId, quantity }],
    ...(reason ? { reason } : {}),
    ...(reference ? { reference } : {}),
  };
  const options = { params: { header: { 'Idempotency-Key': key } }, body };
  if (type === 'IN') return unwrap(api.POST('/api/v1/stock-movements/entries', options));
  if (type === 'OUT') return unwrap(api.POST('/api/v1/stock-movements/exits', options));
  return unwrap(api.POST('/api/v1/stock-movements/adjustments', options));
}

export const useRecordStock = () =>
  useIdempotentMutation(send, {
    onSuccess: ({ movements }, { productId }) => {
      const [movement] = movements;
      if (!movement) return;
      queryClient.setQueryData<ProductDetail>(
        ['product', productId],
        (product) => product && { ...product, currentStock: movement.newStock },
      );
    },
    onSettled: (_, error, { productId }) => {
      if (error && isOutcomeUnknown(error)) return;
      void queryClient.invalidateQueries({ queryKey: ['product', productId] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    },
  });
